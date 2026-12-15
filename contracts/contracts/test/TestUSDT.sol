// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Local-only Tether-like token: 6 decimals, no bool returns, approve reverts unless the
///         allowance is reset to 0 first, and anyone can mint (testing only).
contract TestUSDT {
    string public constant name = "Test Tether USD";
    string public constant symbol = "USDT";
    uint8 public constant decimals = 6;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 v) external { totalSupply += v; balanceOf[to] += v; emit Transfer(address(0), to, v); }

    function transfer(address to, uint256 v) external { _move(msg.sender, to, v); }

    function transferFrom(address from, address to, uint256 v) external {
        require(allowance[from][msg.sender] >= v, "allowance");
        allowance[from][msg.sender] -= v;
        _move(from, to, v);
    }

    function approve(address s, uint256 v) external {
        require(v == 0 || allowance[msg.sender][s] == 0, "reset first");
        allowance[msg.sender][s] = v;
        emit Approval(msg.sender, s, v);
    }

    function _move(address from, address to, uint256 v) private {
        require(balanceOf[from] >= v, "balance");
        balanceOf[from] -= v; balanceOf[to] += v;
        emit Transfer(from, to, v);
    }
}
