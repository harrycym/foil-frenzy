const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { loadFixture, mine } = require("@nomicfoundation/hardhat-network-helpers");
const { CATALOGUE, VALUES_KUB, VALUES_USDT, TIERS, tierArg, configure } = require("../scripts/game-config");

const KUB = 0, USDT = 1;
const PENDING = 1n, OPENED = 2n, EXPIRED = 3n;

async function deploy() {
  const [owner, alice, bob] = await ethers.getSigners();
  const entropy = await (await ethers.getContractFactory("TestEntropy")).deploy();
  const usdt = await (await ethers.getContractFactory("TestUSDT")).deploy();
  const foil = await (await ethers.getContractFactory("FoilPacks")).deploy(entropy.target, usdt.target, owner.address);
  await configure(foil);
  // treasury seed so sell-backs of big pulls can always be paid in tests
  await owner.sendTransaction({ to: foil.target, value: ethers.parseEther("20") });
  await usdt.mint(foil.target, 10_000_000n);
  for (const s of [alice, bob]) await usdt.mint(s.address, 100_000_000n);
  return { owner, alice, bob, entropy, usdt, foil };
}

async function sendValue(foil, tier) {
  const [price, , fee] = await foil.quote(tier);
  return price + fee * 2n;
}

async function buy(foil, signer, tier = 0) {
  const tx = await foil.connect(signer).buyPack(tier, { value: await sendValue(foil, tier) });
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return foil.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "PackBought");
  return { packId: ev.args.packId, requestId: ev.args.requestId, rc, tx };
}

async function reveal(entropy, requestId) {
  await mine(1);
  const tx = await entropy.reveal(requestId);
  return tx.wait();
}

describe("FoilPacks", function () {
  it("publishes odds, catalogue, values and the average return", async function () {
    const { foil } = await loadFixture(deploy);
    expect(await foil.tierCount()).to.equal(3);
    const t2 = await foil.getTier(2);
    expect(t2.cards).to.equal(5);
    expect(t2.guaranteedRarity).to.equal(2);
    expect((await foil.getCatalogue()).map(Number)).to.deep.equal(CATALOGUE);
    const [k, u] = await foil.getValues();
    expect(k[4]).to.equal(VALUES_KUB[4]);
    expect(u[0]).to.equal(VALUES_USDT[0]);
    const rtp = [];
    for (let i = 0; i < 3; i++) rtp.push(Number(await foil.returnToPlayerBps(i, KUB)));
    // interface doc: ~77% / ~81% / ~75%
    expect(rtp[0]).to.be.within(7500, 7800);
    expect(rtp[1]).to.be.within(8000, 8300);
    expect(rtp[2]).to.be.within(7300, 7700);
    expect(Number(await foil.returnToPlayerBps(0, USDT))).to.be.within(7500, 7800);
  });

  it("buys a KUB pack, refunds the surplus and opens it with the randomness", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    const [price, , fee] = await foil.quote(0);
    const before = await ethers.provider.getBalance(alice.address);
    const { packId, requestId, rc, tx } = await buy(foil, alice, 0);
    const gasCost = rc.gasUsed * tx.gasPrice;
    const after = await ethers.provider.getBalance(alice.address);
    // she paid price + the real fee at her gas price (fee() is gas-price dependent), surplus came back
    const paid = before - after - gasCost;
    expect(paid).to.be.gte(price);
    expect(paid).to.be.lte(price + fee * 2n);
    expect((await foil.packInfo(packId)).status).to.equal(PENDING);
    expect(await foil.lastPackOf(alice.address)).to.equal(packId);
    expect(await foil.packCards(packId)).to.have.length(0);

    const r = await reveal(entropy, requestId);
    const opened = r.logs.map((l) => { try { return foil.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "PackOpened");
    expect(opened, "PackOpened").to.not.equal(undefined);
    expect(opened.args.tokenIds).to.have.length(3);
    const p = await foil.packInfo(packId);
    expect(p.status).to.equal(OPENED);
    const cards = await foil.packCards(packId);
    expect(cards).to.have.length(3);
    for (const c of cards) {
      expect(c.owner).to.equal(alice.address);
      expect(CATALOGUE[Number(c.cardId)]).to.equal(Number(c.rarity));
      expect(c.value).to.equal(VALUES_KUB[Number(c.rarity)]);
      expect(c.serial).to.be.gte(1);
    }
    expect(await foil.balanceOf(alice.address)).to.equal(3);
    expect(await foil.cardsOf(alice.address)).to.have.length(3);
    const st = await foil.playerStats(alice.address);
    expect(st.packsOpened).to.equal(1);
    expect(st.streak).to.equal(1);
    expect(st.xp).to.be.gte(30);
    const feed = await foil.recentPulls();
    expect(feed).to.have.length(1);
    expect(feed[0].player).to.equal(alice.address);
  });

  it("rejects too little KUB, a bad tier, and buying while paused", async function () {
    const { foil, alice, owner } = await loadFixture(deploy);
    const [price] = await foil.quote(0);
    await expect(foil.connect(alice).buyPack(0, { value: price })).to.be.revertedWith("fee");
    await expect(foil.connect(alice).buyPack(7, { value: price * 2n })).to.be.revertedWith("bad tier");
    await foil.connect(owner).setPaused(true);
    await expect(foil.connect(alice).buyPack(0, { value: price * 2n })).to.be.revertedWith("paused");
  });

  it("Golden pack always has an Epic or better last card", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    for (let i = 0; i < 6; i++) {
      const { packId, requestId } = await buy(foil, alice, 2);
      await reveal(entropy, requestId);
      const cards = await foil.packCards(packId);
      expect(cards).to.have.length(5);
      expect(Number(cards[4].rarity)).to.be.gte(2);
    }
  });

  it("draws rarities roughly at the published odds", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    await foil.setCaps(ethers.parseEther("1000"), 1_000_000_000n);
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 60; i++) {
      const { packId, requestId } = await buy(foil, alice, 1);
      await reveal(entropy, requestId);
      for (const c of await foil.packCards(packId)) counts[Number(c.rarity)]++;
    }
    // 300 cards at 55% common: expect between 40% and 70%
    expect(counts[0]).to.be.within(120, 210);
    expect(counts[1]).to.be.within(55, 125);
  });

  it("sells cards back at once from the treasury", async function () {
    const { foil, entropy, alice, bob } = await loadFixture(deploy);
    const { packId, requestId } = await buy(foil, alice, 0);
    await reveal(entropy, requestId);
    const cards = await foil.packCards(packId);
    const ids = cards.map((c) => c.tokenId);
    const total = cards.reduce((s, c) => s + c.value, 0n);
    await expect(foil.connect(bob).sellBack(ids)).to.be.revertedWith("not your card");
    const before = await ethers.provider.getBalance(alice.address);
    const stx = await foil.connect(alice).sellBack(ids);
    const rc = await stx.wait();
    const after = await ethers.provider.getBalance(alice.address);
    expect(after - before + rc.gasUsed * stx.gasPrice).to.equal(total);
    expect(await foil.balanceOf(alice.address)).to.equal(0);
    expect((await foil.playerStats(alice.address)).cardsSold).to.equal(3);
    await expect(foil.connect(alice).sellBack(ids)).to.be.revertedWith("not your card");
  });

  it("refuses a sell-back the treasury can't pay, and the card stays with the player", async function () {
    const { foil, entropy, alice, owner } = await loadFixture(deploy);
    const { packId, requestId } = await buy(foil, alice, 0);
    await reveal(entropy, requestId);
    const bal = await ethers.provider.getBalance(foil.target);
    await foil.connect(owner).withdrawKub(owner.address, bal);
    const ids = (await foil.packCards(packId)).map((c) => c.tokenId);
    await expect(foil.connect(alice).sellBack(ids)).to.be.revertedWith("treasury low");
    expect(await foil.balanceOf(alice.address)).to.equal(3);
  });

  it("buys with USDT (approve reset quirk) and sells back in USDT", async function () {
    const { foil, entropy, usdt, alice } = await loadFixture(deploy);
    const [, priceUsdt, fee] = await foil.quote(1);
    await usdt.connect(alice).approve(foil.target, priceUsdt * 10n);
    await expect(usdt.connect(alice).approve(foil.target, priceUsdt)).to.be.revertedWith("reset first");
    const before = await usdt.balanceOf(alice.address);
    const rc = await (await foil.connect(alice).buyPackUsdt(1, { value: fee * 2n })).wait();
    expect(before - (await usdt.balanceOf(alice.address))).to.equal(priceUsdt);
    const ev = rc.logs.map((l) => { try { return foil.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "PackBought");
    expect(ev.args.currency).to.equal(USDT);
    await reveal(entropy, ev.args.requestId);
    const cards = await foil.packCards(ev.args.packId);
    for (const c of cards) {
      expect(c.currency).to.equal(USDT);
      expect(c.value).to.equal(VALUES_USDT[Number(c.rarity)]);
    }
    const total = cards.reduce((s, c) => s + c.value, 0n);
    const mid = await usdt.balanceOf(alice.address);
    await foil.connect(alice).sellBack(cards.map((c) => c.tokenId));
    expect((await usdt.balanceOf(alice.address)) - mid).to.equal(total);
  });

  it("caps the value waiting on one reveal block", async function () {
    const { foil, alice, bob, owner } = await loadFixture(deploy);
    await foil.connect(owner).setCaps(ethers.parseEther("1.5"), 3_000_000n);
    const v = await sendValue(foil, 2);
    await network.provider.send("evm_setAutomine", [false]);
    try {
      const a = await foil.connect(alice).buyPack(2, { value: v, gasLimit: 800000 });
      const b = await foil.connect(bob).buyPack(2, { value: v, gasLimit: 800000 });
      await mine(1);
      const ra = await ethers.provider.getTransactionReceipt(a.hash);
      const rb = await ethers.provider.getTransactionReceipt(b.hash);
      expect(ra.status).to.equal(1);
      expect(rb.status).to.equal(0); // 1.2 + 1.2 > 1.5 on the same block
    } finally {
      await network.provider.send("evm_setAutomine", [true]);
    }
  });

  it("only the owner can change settings or withdraw", async function () {
    const { foil, alice } = await loadFixture(deploy);
    await expect(foil.connect(alice).setPaused(true)).to.be.revertedWithCustomError(foil, "OwnableUnauthorizedAccount");
    await expect(foil.connect(alice).withdrawKub(alice.address, 1)).to.be.revertedWithCustomError(foil, "OwnableUnauthorizedAccount");
    await expect(foil.connect(alice).setTier(0, tierArg(TIERS[0]))).to.be.revertedWithCustomError(foil, "OwnableUnauthorizedAccount");
  });

  it("rejects a spoofed randomness callback", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    const { requestId } = await buy(foil, alice, 0);
    await expect(foil.connect(alice).onRandomness(requestId, 12345)).to.be.revertedWith("only entropy");
  });

  it("an expired request opens as the worst-case pack", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    const { packId } = await buy(foil, alice, 2);
    await expect(foil.resolveExpired(packId)).to.be.revertedWith("not expired");
    await mine(300);
    await foil.resolveExpired(packId);
    const p = await foil.packInfo(packId);
    expect(p.status).to.equal(EXPIRED);
    const cards = await foil.packCards(packId);
    expect(cards.slice(0, 4).every((c) => Number(c.rarity) === 0)).to.equal(true);
    expect(Number(cards[4].rarity)).to.equal(2); // Golden guarantee still applies
    await expect(foil.resolveExpired(packId)).to.be.revertedWith("not pending");
  });

  it("if the callback runs out of gas, anyone can settle it once", async function () {
    const { foil, entropy, alice, owner } = await loadFixture(deploy);
    await foil.connect(owner).setTier(1, { ...tierArg(TIERS[1]), cbGas: 100000 });
    const { packId, requestId } = await buy(foil, alice, 1);
    const r = await reveal(entropy, requestId);
    const failed = r.logs.map((l) => { try { return entropy.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "CallbackFailed");
    expect(failed, "CallbackFailed").to.not.equal(undefined);
    expect((await foil.packInfo(packId)).status).to.equal(PENDING);
    await foil.settle(requestId);
    expect((await foil.packInfo(packId)).status).to.equal(OPENED);
    await expect(foil.settle(requestId)).to.be.revertedWith("already delivered");
  });

  it("works for a smart-account player (a contract wallet)", async function () {
    const { foil, entropy, alice } = await loadFixture(deploy);
    const acct = await (await ethers.getContractFactory("TestSmartAccount")).deploy();
    await alice.sendTransaction({ to: acct.target, value: ethers.parseEther("2") });
    const v = await sendValue(foil, 0);
    const data = foil.interface.encodeFunctionData("buyPack", [0]);
    await acct.exec(foil.target, v, data);
    const packId = await foil.lastPackOf(acct.target);
    const p = await foil.packInfo(packId);
    await reveal(entropy, p.requestId);
    const cards = await foil.packCards(packId);
    expect(cards[0].owner).to.equal(acct.target);
    const sell = foil.interface.encodeFunctionData("sellBack", [cards.map((c) => c.tokenId)]);
    await acct.exec(foil.target, 0, sell);
    expect(await foil.balanceOf(acct.target)).to.equal(0);
  });

  it("measures callback gas so cbGas has headroom", async function () {
    const { foil, entropy, usdt, alice, bob, owner } = await loadFixture(deploy);
    // baseline: what a reveal costs with a callback that does nothing (cbGas big, consumer = plain EOA)
    await (await entropy.requestCallback(ethers.ZeroHash, usdt.target, 100000, { value: ethers.parseEther("1") })).wait();
    const baseId = (await entropy.nextId()) - 1n;
    await mine(1);
    const base = (await (await entropy.reveal(baseId)).wait()).gasUsed;
    // worst case: fresh owner (balance slot from zero), fresh serial counters
    const signers = [alice, bob, owner];
    const measured = [];
    for (const tier of [0, 1, 2]) {
      const t = await foil.getTier(tier);
      await foil.connect(owner).setTier(tier, { ...tierArg(TIERS[tier]), cbGas: 3000000 });
      const { requestId } = await buy(foil, signers[tier], tier);
      await mine(1);
      const used = (await (await entropy.reveal(requestId)).wait()).gasUsed - base;
      console.log(`      tier ${tier}: callback ~${used} gas, configured cbGas ${t.cbGas}`);
      measured.push([Number(used), Number(t.cbGas)]);
    }
    for (const [used, cb] of measured) expect(used * 1.25).to.be.lessThan(cb);
  });
});
