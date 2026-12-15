// Local dev chain only: plays Durian's keeper. Reveals every TestEntropy request about 2 s after it is made,
// and funds FUND=0x... (comma separated) with 100 ETH-as-KUB + 100 test USDT at start.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const a = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "lib", "addresses.json"), "utf8")).local;
  const [keeper] = await ethers.getSigners();
  const entropy = await ethers.getContractAt("TestEntropy", a.entropy);
  const usdt = await ethers.getContractAt("TestUSDT", a.usdt);
  await keeper.sendTransaction({ to: a.FoilPacks, value: ethers.parseEther("50") }); // treasury seed
  await usdt.mint(a.FoilPacks, 50_000_000n);
  for (const addr of (process.env.FUND || "").split(",").filter(Boolean)) {
    await keeper.sendTransaction({ to: addr, value: ethers.parseEther("100") });
    await usdt.mint(addr, 100_000_000n);
    console.log(`funded ${addr}: 100 KUB + 100 USDT (local test coins)`);
  }
  let next = Number(await entropy.nextId());
  console.log(`keeper running: FoilPacks ${a.FoilPacks}, TestEntropy ${a.entropy}, TestUSDT ${a.usdt}`);
  for (;;) {
    let upto;
    try { upto = Number(await entropy.nextId()); } catch { await new Promise((r) => setTimeout(r, 1000)); continue; } // dropped connection: retry
    if (upto > next) {
      await new Promise((r) => setTimeout(r, 1500));
      await ethers.provider.send("evm_mine", []).catch(() => {});
      for (let id = next; id < upto; id++) {
        try { await (await entropy.reveal(id)).wait(); console.log(`revealed request ${id}`); } catch (e) { console.log(`reveal ${id} failed: ${e.shortMessage || e.message}`); }
      }
      next = upto;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
