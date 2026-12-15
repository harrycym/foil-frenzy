// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Local-only stand-in for a smart-account wallet (like KUB Wallet): a contract that sends calls.
contract TestSmartAccount {
    receive() external payable {}

    function exec(address to, uint256 value, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        return ret;
    }
}
