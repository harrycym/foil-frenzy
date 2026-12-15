// Runs only against a local copy of KUB Mainnet (npm run test:fork): the REAL Durian Entropy V21 settles a pack.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { mine } = require("@nomicfoundation/hardhat-network-helpers");
const { configure, TIERS } = require("../scripts/game-config");

const DURIAN = "0xa32236611eC11980B1F15760eB3432f7e25EFdC8";
const USDT = "0x21CdC3706B8C7B1836Df0E533Dd884069521350B";
const GP = 30_000_000_000n; // KUB Mainnet gas price (legacy tx)

(process.env.FORK === "1" ? describe : describe.skip)("FoilPacks on a copy of KUB Mainnet (real Durian)", function () {
  it("buys each pack tier, the real Durian reveals it, cards are minted", async function () {
    const [owner, alice] = await ethers.getSigners();
    const foil = await (await ethers.getContractFactory("FoilPacks")).deploy(DURIAN, USDT, owner.address, { gasPrice: GP });
    const dep = await foil.deploymentTransaction().wait();
    console.log(`      deploy gas ${dep.gasUsed} = ${ethers.formatEther(dep.gasUsed * GP)} KUB at 30 gwei`);
    await configure(foil);
    await owner.sendTransaction({ to: foil.target, value: ethers.parseEther("5"), gasPrice: GP });
    const durian = await ethers.getContractAt("DurianEntropyV21", DURIAN);
    for (let tier = 0; tier < TIERS.length; tier++) {
      const [price, , feeFloor] = await foil.quote(tier);
      const tx = await foil.connect(alice).buyPack(tier, { value: price + feeFloor * 2n, gasPrice: GP });
      const rc = await tx.wait();
      const ev = rc.logs.map((l) => { try { return foil.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "PackBought");
      const req = ev.args.requestId;
      const feeAt30 = await durian.fee.staticCall(Number(TIERS[tier].cbGas), { gasPrice: GP });
      console.log(`      tier ${tier}: buy gas ${rc.gasUsed} (${ethers.formatEther(rc.gasUsed * GP)} KUB), Durian fee ~${ethers.formatEther(feeAt30)} KUB, request ${req}`);
      await mine(2);
      const r = await (await durian.reveal(req, { gasPrice: GP })).wait();
      const failed = r.logs.some((l) => { try { return durian.interface.parseLog(l).name === "CallbackFailed"; } catch { return false; } });
      expect(failed, "callback failed").to.equal(false);
      const p = await foil.packInfo(ev.args.packId);
      expect(p.status).to.equal(2n);
      const cards = await foil.packCards(ev.args.packId);
      expect(cards.length).to.equal(Number(TIERS[tier].cards));
      console.log(`      tier ${tier}: opened, rarities ${cards.map((c) => c.rarity).join(",")}`);
      const s = await (await foil.connect(alice).sellBack(cards.map((c) => c.tokenId), { gasPrice: GP })).wait();
      console.log(`      tier ${tier}: sell-back gas ${s.gasUsed}`);
    }
  });
});
