// Scans compiled bytecode for opcodes KUB Mainnet rejects (PUSH0, MCOPY, TLOAD/TSTORE, BLOB*) and checks EIP-170 size.
// From the event's Privy kit (section 5). Run: npm run check
const hre = require("hardhat");
const BANNED = { 0x5f: "PUSH0", 0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY", 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE", 0x48: "BASEFEE" };
const CONTRACTS = (process.env.CONTRACTS || "FoilPacks,TestEntropy,TestUSDT").split(",");

function scan(hex) {
  let b = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (b.length > 2) { // cut the CBOR metadata tail
    const metaLen = b.readUInt16BE(b.length - 2);
    if (metaLen + 2 <= b.length) b = b.subarray(0, b.length - metaLen - 2);
    // solc may append a data blob after the code's final INVALID (0xfe); it is never executed
    const blob = b.length - 33;
    if (blob > 0 && b[blob] === 0xfe) b = b.subarray(0, blob + 1);
  }
  const found = [];
  for (let i = 0; i < b.length; i++) {
    const op = b[i];
    if (BANNED[op]) found.push(`${BANNED[op]}@${i}`);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f; // skip PUSH1..PUSH32 data
  }
  return found;
}

(async () => {
  await hre.run("compile", { quiet: true });
  let bad = false;
  for (const name of CONTRACTS) {
    let a;
    try { a = await hre.artifacts.readArtifact(name); } catch { console.log(name, "not built yet"); continue; }
    const size = (a.deployedBytecode.length - 2) / 2;
    const banned = [...scan(a.deployedBytecode), ...scan(a.bytecode)];
    console.log(name, { size, eip170: size <= 24576, banned: banned.slice(0, 3) });
    if (size > 24576 || banned.length) bad = true;
  }
  process.exit(bad ? 1 : 0);
})();
