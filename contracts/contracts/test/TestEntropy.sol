// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "../entropy/IEntropyConsumer.sol";

/// @notice Local-only stand-in for Durian Entropy V21 (same function names and Status enum).
///         NOT for any public network: its randomness comes from a blockhash and is for testing only.
contract TestEntropy {
    enum Status { NONE, WAITING, READY, EXPIRED, FULFILLED }

    struct Req { address requester; uint64 revealBlock; uint32 cbGas; bool fulfilled; address consumer; bytes32 seed; uint256 bounty; }

    uint256 public constant EXPIRY = 256;
    uint256 public constant bountyGas = 120_000;
    uint256 public constant minGasPrice = 25 gwei; // same floor as Durian V21 on KUB Mainnet
    uint256 public nextId = 1;
    mapping(uint256 => Req) public requests;
    mapping(uint256 => uint256) public results;
    mapping(uint256 => bytes32) public sealedHash;
    mapping(address => uint256) public withdrawable;
    uint256 public forced; // tests: force the next randomness (0 = off)

    event Requested(uint256 indexed id, address indexed requester, uint64 revealBlock, bytes32 seed, address consumer);
    event Revealed(uint256 indexed id, address indexed requester, uint256 randomness);
    event CallbackFailed(uint256 indexed id, address indexed consumer);

    function _gp() private view returns (uint256) { return tx.gasprice > minGasPrice ? tx.gasprice : minGasPrice; }
    function fee(uint32 cbGas) public view returns (uint256) { return (bountyGas + cbGas) * _gp() * 2; }

    function requestCallback(bytes32 seed, address consumer, uint32 cbGas) external payable returns (uint256 id) {
        uint256 f = fee(cbGas);
        require(msg.value >= f, "fee");
        if (msg.value > f) withdrawable[msg.sender] += msg.value - f;
        id = nextId++;
        requests[id] = Req(msg.sender, uint64(block.number + 1), cbGas, false, consumer, seed, f / 2);
        emit Requested(id, msg.sender, uint64(block.number + 1), seed, consumer);
    }

    function status(uint256 id) public view returns (Status) {
        Req memory q = requests[id];
        if (q.requester == address(0)) return Status.NONE;
        if (q.fulfilled) return Status.FULFILLED;
        if (sealedHash[id] != bytes32(0)) return Status.READY;
        if (block.number <= q.revealBlock) return Status.WAITING;
        if (block.number > uint256(q.revealBlock) + EXPIRY) return Status.EXPIRED;
        return Status.READY;
    }

    function seal(uint256 id) external {
        Req memory q = requests[id];
        require(q.requester != address(0) && !q.fulfilled && sealedHash[id] == bytes32(0) && block.number > q.revealBlock, "cannot seal");
        bytes32 bh = blockhash(q.revealBlock);
        require(bh != bytes32(0), "cannot seal");
        sealedHash[id] = bh;
    }

    function setForced(uint256 r) external { forced = r; }

    function reveal(uint256 id) external returns (uint256 rng) {
        Req memory q = requests[id];
        require(q.requester != address(0), "no request");
        if (q.fulfilled) return results[id];
        bytes32 bh = sealedHash[id];
        if (bh == bytes32(0)) {
            require(block.number > q.revealBlock, "too early");
            bh = blockhash(q.revealBlock);
            require(bh != bytes32(0), "expired");
        }
        rng = forced != 0 ? forced : uint256(keccak256(abi.encodePacked(bh, id, q.requester, q.seed)));
        results[id] = rng;
        requests[id].fulfilled = true;
        withdrawable[msg.sender] += q.bounty;
        emit Revealed(id, q.requester, rng);
        if (q.consumer != address(0)) {
            try IEntropyConsumer(q.consumer).onRandomness{gas: q.cbGas}(id, rng) {} catch { emit CallbackFailed(id, q.consumer); }
        }
    }

    function withdraw() external {
        uint256 a = withdrawable[msg.sender];
        withdrawable[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: a}("");
        require(ok, "withdraw");
    }
}
