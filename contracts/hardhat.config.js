require("@nomicfoundation/hardhat-toolbox");

// The deployer key comes only from the environment, set for one command by scripts/with-key.sh
// (which reads it from the Paperclip secret store). Never put a key in a file.
const accounts = process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [];

// FORK=1 runs the tests against a local copy of KUB Mainnet, so the real Durian Entropy
// contract settles our packs. The public RPC keeps only recent state, so we fork at the latest block
// (set FORK_BLOCK only for a block a few minutes old at most). Run it rarely: it reads from the public RPC.
const FORK = process.env.FORK === "1";
const FORK_BLOCK = process.env.FORK_BLOCK ? Number(process.env.FORK_BLOCK) : undefined;

module.exports = {
  solidity: {
    // KUB Mainnet is pre-Shanghai: no PUSH0 / MCOPY / TSTORE / BASEFEE. Do not raise evmVersion.
    compilers: [{ version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "istanbul" } }],
    overrides: {
      // FoilPacks is close to the 24 KB contract size limit: optimise it for size.
      "contracts/FoilPacks.sol": {
        version: "0.8.24",
        settings: { optimizer: { enabled: true, runs: 1 }, evmVersion: "istanbul" },
      },
    },
  },
  networks: {
    hardhat: {
      hardfork: "istanbul", // match KUB Mainnet: local tests reject PUSH0 and BASEFEE too
      chains: { 96: { hardforkHistory: { merge: 0 } } }, // needed when forking KUB Mainnet
      ...(FORK
        ? { forking: { url: "https://rpc.bitkubchain.io", ...(FORK_BLOCK ? { blockNumber: FORK_BLOCK } : {}) }, chainId: 96 }
        : {}),
    },
    kubMainnet: { url: "https://rpc.bitkubchain.io", chainId: 96, accounts },
    kubTestnet: { url: "https://rpc-testnet.bitkubchain.io", chainId: 25925, accounts },
  },
  etherscan: {
    apiKey: { kubMainnet: "no-api-key", kubTestnet: "no-api-key" },
    customChains: [
      { network: "kubMainnet", chainId: 96,
        urls: { apiURL: "https://www.kubscan.com/api", browserURL: "https://www.kubscan.com" } },
      { network: "kubTestnet", chainId: 25925,
        urls: { apiURL: "https://testnet.kubscan.com/api", browserURL: "https://testnet.kubscan.com" } },
    ],
  },
  sourcify: { enabled: false },
  mocha: { timeout: 300000 },
};
