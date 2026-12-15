// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./entropy/EntropyConsumerV21.sol";
import "./entropy/EntropyLib.sol";

/// @title Foil Frenzy packs
/// @notice Buy a pack (KUB or USDT), get a fair random draw from Durian Entropy, receive the cards as ERC-721
///         tokens, and sell any card back to the treasury at once for its listed value. Odds, values and the
///         average return of every pack are readable on chain.
contract FoilPacks is ERC721, Ownable, ReentrancyGuard, EntropyConsumerV21 {
    using SafeERC20 for IERC20;

    uint8 internal constant RARITIES = 5;
    uint8 internal constant CUR_KUB = 0;
    uint8 internal constant CUR_USDT = 1;
    uint8 internal constant ST_NONE = 0;
    uint8 internal constant ST_PENDING = 1;
    uint8 internal constant ST_OPENED = 2;
    uint8 internal constant ST_EXPIRED = 3;
    uint256 internal constant FEED_SIZE = 20;

    struct Tier {
        uint128 priceKub;
        uint128 priceUsdt;
        uint8 cards;
        uint8 guaranteedRarity;
        uint32 cbGas;
        bool active;
        uint16[5] oddsBps;
    }

    struct Pack {
        address player;
        uint8 tier;
        uint8 currency;
        uint8 status;
        uint8 cards;
        uint64 boughtBlock;
        uint256 requestId;
        uint256 firstTokenId;
    }

    struct CardData {
        uint16 cardId;
        uint8 rarity;
        uint8 currency;
        uint32 serial;
        uint128 value;
    }

    struct Card {
        uint256 tokenId;
        uint16 cardId;
        uint8 rarity;
        uint32 serial;
        uint8 currency;
        uint256 value;
        address owner;
    }

    struct Pull {
        address player;
        uint256 tokenId;
        uint16 cardId;
        uint8 rarity;
        uint32 serial;
        uint40 time;
    }

    struct StatsData {
        uint32 packsOpened;
        uint32 cardsSold;
        uint64 xp;
        uint32 streak;
        uint32 bestStreak;
        uint32 lastDay;
        uint8 bestRarity;
    }

    struct Stats {
        uint32 packsOpened;
        uint32 cardsSold;
        uint64 xp;
        uint32 streak;
        uint32 bestStreak;
        uint8 bestRarity;
    }

    IERC20 public immutable usdt;

    bool public paused;
    uint256 public perBlockCapKub;
    uint256 public perBlockCapUsdt;
    string private _base;

    Tier[] private _tiers;
    uint8[] private _catalogue;
    uint16[][5] private _byRarity;
    uint256[5] private _valueKub;
    uint256[5] private _valueUsdt;

    uint256 public packCount;
    uint256 public nextTokenId = 1;
    mapping(uint256 => Pack) private _packs;
    mapping(uint256 => uint256) public packOfRequest;
    mapping(address => uint256) public lastPackOf;
    mapping(uint256 => CardData) private _cards;
    mapping(uint16 => uint32) public mintedOf;
    mapping(address => StatsData) private _stats;
    mapping(uint256 => uint256) internal committedKubAt;
    mapping(uint256 => uint256) internal committedUsdtAt;

    Pull[20] private _feed;
    uint256 private _feedCount;

    event PackBought(uint256 indexed packId, address indexed player, uint8 indexed tier, uint8 currency, uint256 price, uint256 requestId);
    event PackOpened(uint256 indexed packId, address indexed player, uint8 indexed tier, uint256[] tokenIds, uint16[] cardIds, uint8[] rarities, uint32[] serials);
    event BigPull(uint256 indexed packId, address indexed player, uint256 indexed tokenId, uint16 cardId, uint8 rarity, uint32 serial);
    event CardSold(uint256 indexed tokenId, address indexed player, uint16 cardId, uint8 rarity, uint8 currency, uint256 value);
    event PackExpired(uint256 indexed packId, address indexed player);
    event TierSet(uint8 indexed tier);
    event CatalogueSet(uint8[] rarities);
    event ValuesSet(uint256[5] kub, uint256[5] usdt);
    event CapsSet(uint256 kub, uint256 usdt);
    event PausedSet(bool paused);
    event Withdrawn(uint8 currency, address indexed to, uint256 amount);

    constructor(address entropy_, address usdt_, address owner_)
        ERC721("Foil Frenzy Cards", "FOIL")
        Ownable(owner_)
        EntropyConsumerV21(entropy_)
    {
        usdt = IERC20(usdt_);
        perBlockCapKub = 5 ether;
        perBlockCapUsdt = 3e6;
    }

    // ───────────────────────────── player writes ─────────────────────────────

    function buyPack(uint8 tier) external payable nonReentrant returns (uint256 packId) {
        Tier memory t = _activeTier(tier);
        require(t.priceKub > 0, "bad tier");
        uint256 rb = block.number + 1;
        committedKubAt[rb] += t.priceKub;
        require(committedKubAt[rb] <= perBlockCapKub, "block cap");
        uint256 f = entropy.fee(t.cbGas);
        require(msg.value >= uint256(t.priceKub) + f, "fee");
        packId = _startPack(tier, t, CUR_KUB, t.priceKub);
        _refund(msg.value - t.priceKub - f);
    }

    function buyPackUsdt(uint8 tier) external payable nonReentrant returns (uint256 packId) {
        Tier memory t = _activeTier(tier);
        require(t.priceUsdt > 0, "no usdt price");
        uint256 rb = block.number + 1;
        committedUsdtAt[rb] += t.priceUsdt;
        require(committedUsdtAt[rb] <= perBlockCapUsdt, "block cap");
        uint256 f = entropy.fee(t.cbGas);
        require(msg.value >= f, "fee");
        usdt.safeTransferFrom(msg.sender, address(this), t.priceUsdt);
        packId = _startPack(tier, t, CUR_USDT, t.priceUsdt);
        _refund(msg.value - f);
    }

    function sellBack(uint256[] calldata tokenIds) external nonReentrant {
        require(!paused, "paused");
        require(tokenIds.length > 0 && tokenIds.length <= 50, "bad count");
        uint256 kub;
        uint256 usd;
        for (uint256 i = 0; i < tokenIds.length; i++) {
            uint256 id = tokenIds[i];
            require(_ownerOf(id) == msg.sender, "not your card");
            CardData memory c = _cards[id];
            if (c.currency == CUR_KUB) kub += c.value;
            else usd += c.value;
            _burn(id);
            emit CardSold(id, msg.sender, c.cardId, c.rarity, c.currency, c.value);
        }
        require(kub <= address(this).balance, "treasury low");
        require(usd == 0 || usd <= usdt.balanceOf(address(this)), "treasury low");
        _stats[msg.sender].cardsSold += uint32(tokenIds.length);
        if (usd > 0) usdt.safeTransfer(msg.sender, usd);
        if (kub > 0) {
            (bool ok, ) = payable(msg.sender).call{value: kub}("");
            require(ok, "pay failed");
        }
    }

    function resolveExpired(uint256 packId) external nonReentrant {
        Pack storage p = _packs[packId];
        require(p.status == ST_PENDING, "not pending");
        require(entropy.status(p.requestId) == DurianEntropyV21.Status.EXPIRED, "not expired");
        _open(packId, 0, true);
    }

    // ───────────────────────────── randomness ─────────────────────────────

    function _onRandomness(uint256 id, uint256 rng) internal override {
        uint256 packId = packOfRequest[id];
        if (packId == 0 || _packs[packId].status != ST_PENDING) return;
        _open(packId, rng, false);
    }

    function _startPack(uint8 tier, Tier memory t, uint8 currency, uint256 price) private returns (uint256 packId) {
        packId = ++packCount;
        bytes32 seed = keccak256(abi.encode(msg.sender, packId, block.number));
        uint256 req = _roll(seed, t.cbGas);
        _packs[packId] = Pack({
            player: msg.sender,
            tier: tier,
            currency: currency,
            status: ST_PENDING,
            cards: t.cards,
            boughtBlock: uint64(block.number),
            requestId: req,
            firstTokenId: 0
        });
        packOfRequest[req] = packId;
        lastPackOf[msg.sender] = packId;
        emit PackBought(packId, msg.sender, tier, currency, price, req);
    }

    struct Opened {
        uint256[] tokenIds;
        uint16[] cardIds;
        uint8[] rarities;
        uint32[] serials;
        uint256 best;
        uint64 xp;
        address player;
        uint8 cur;
    }

    function _open(uint256 packId, uint256 rng, bool worst) private {
        Pack storage p = _packs[packId];
        Tier memory t = _tiers[p.tier];
        uint256 n = p.cards;
        Opened memory o = Opened(new uint256[](n), new uint16[](n), new uint8[](n), new uint32[](n), 0, 0, p.player, p.currency);
        uint256 first = nextTokenId;

        for (uint256 i = 0; i < n; i++) {
            uint256 packed = _rollCard(t, i == n - 1 ? t.guaranteedRarity : 0, rng, i, worst);
            _mintCard(o, i, first + i, packed);
            if (o.rarities[i] >= 3) emit BigPull(packId, o.player, o.tokenIds[i], o.cardIds[i], o.rarities[i], o.serials[i]);
        }
        nextTokenId = first + n;
        p.firstTokenId = first;
        p.status = worst ? ST_EXPIRED : ST_OPENED;

        uint256 b = o.best;
        address player = o.player;
        _feed[_feedCount % FEED_SIZE] = Pull(player, o.tokenIds[b], o.cardIds[b], o.rarities[b], o.serials[b], uint40(block.timestamp));
        _feedCount++;
        _bumpStats(player, o.xp, o.rarities[b]);

        if (worst) emit PackExpired(packId, player);
        emit PackOpened(packId, player, p.tier, o.tokenIds, o.cardIds, o.rarities, o.serials);
    }

    /// @dev Returns (rarity << 16) | cardId.
    function _rollCard(Tier memory t, uint8 floor_, uint256 rng, uint256 i, bool worst) private view returns (uint256) {
        if (worst) return (uint256(floor_) << 16) | _byRarity[floor_][0];
        uint8 r = _pickRarity(t.oddsBps, floor_, EntropyLib.pick(rng, 2 * i, _oddsFrom(t.oddsBps, floor_)));
        uint16[] storage pool = _byRarity[r];
        return (uint256(r) << 16) | pool[EntropyLib.pick(rng, 2 * i + 1, pool.length)];
    }

    function _mintCard(Opened memory o, uint256 i, uint256 tokenId, uint256 packed) private {
        uint8 cur = o.cur;
        uint8 r = uint8(packed >> 16);
        uint16 cardId = uint16(packed);
        uint32 serial = ++mintedOf[cardId];
        _cards[tokenId] = CardData({
            cardId: cardId,
            rarity: r,
            currency: cur,
            serial: serial,
            value: uint128(cur == CUR_KUB ? _valueKub[r] : _valueUsdt[r])
        });
        _mint(o.player, tokenId);
        o.tokenIds[i] = tokenId;
        o.cardIds[i] = cardId;
        o.rarities[i] = r;
        o.serials[i] = serial;
        o.xp += _xpFor(r);
        if (r > o.rarities[o.best]) o.best = i;
    }

    function _pickRarity(uint16[5] memory odds, uint8 floor_, uint256 x) private pure returns (uint8) {
        for (uint8 r = floor_; r < RARITIES; r++) {
            if (x < odds[r]) return r;
            x -= odds[r];
        }
        return RARITIES - 1;
    }

    function _oddsFrom(uint16[5] memory odds, uint8 floor_) private pure returns (uint256 s) {
        for (uint8 r = floor_; r < RARITIES; r++) s += odds[r];
    }

    function _xpFor(uint8 r) private pure returns (uint64) {
        if (r == 0) return 10;
        if (r == 1) return 25;
        if (r == 2) return 60;
        if (r == 3) return 150;
        return 500;
    }

    function _bumpStats(address player, uint64 xp, uint8 bestR) private {
        StatsData storage s = _stats[player];
        uint32 day = uint32(block.timestamp / 1 days);
        if (s.lastDay != day) {
            s.streak = (s.lastDay + 1 == day && s.streak > 0) ? s.streak + 1 : 1;
            s.lastDay = day;
            if (s.streak > s.bestStreak) s.bestStreak = s.streak;
        }
        s.packsOpened += 1;
        s.xp += xp;
        if (bestR > s.bestRarity) s.bestRarity = bestR;
    }

    function _activeTier(uint8 tier) private view returns (Tier memory t) {
        require(!paused, "paused");
        require(tier < _tiers.length, "bad tier");
        t = _tiers[tier];
        require(t.active, "bad tier");
    }

    function _refund(uint256 amount) private {
        if (amount == 0) return;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "refund failed");
    }

    // ───────────────────────────── admin ─────────────────────────────

    function setTier(uint8 id, Tier calldata t) external onlyOwner {
        require(t.cards >= 1 && t.cards <= 10, "cards");
        require(t.guaranteedRarity < RARITIES, "guarantee");
        require(t.cbGas >= 100_000 && t.cbGas <= 3_000_000, "cbGas");
        uint256 s;
        for (uint256 r = 0; r < RARITIES; r++) s += t.oddsBps[r];
        require(s == 10_000, "odds");
        require(_oddsFrom(t.oddsBps, t.guaranteedRarity) > 0, "odds");
        if (id == _tiers.length) _tiers.push(t);
        else {
            require(id < _tiers.length, "bad tier");
            _tiers[id] = t;
        }
        emit TierSet(id);
    }

    function setCatalogue(uint8[] calldata rarities) external onlyOwner {
        require(rarities.length > 0 && rarities.length <= 1000, "catalogue");
        for (uint256 r = 0; r < RARITIES; r++) delete _byRarity[r];
        for (uint256 i = 0; i < rarities.length; i++) {
            require(rarities[i] < RARITIES, "rarity");
            _byRarity[rarities[i]].push(uint16(i));
        }
        for (uint256 r = 0; r < RARITIES; r++) require(_byRarity[r].length > 0, "empty rarity");
        _catalogue = rarities;
        emit CatalogueSet(rarities);
    }

    function setValues(uint256[5] calldata kub, uint256[5] calldata usd) external onlyOwner {
        for (uint256 r = 0; r < RARITIES; r++) {
            require(kub[r] <= type(uint128).max && usd[r] <= type(uint128).max, "value");
        }
        _valueKub = kub;
        _valueUsdt = usd;
        emit ValuesSet(kub, usd);
    }

    function setCaps(uint256 kub, uint256 usd) external onlyOwner {
        perBlockCapKub = kub;
        perBlockCapUsdt = usd;
        emit CapsSet(kub, usd);
    }

    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit PausedSet(p);
    }

    function setImageBase(string calldata b) external onlyOwner {
        _base = b;
    }

    function withdrawKub(address to, uint256 amount) external onlyOwner nonReentrant {
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "pay failed");
        emit Withdrawn(CUR_KUB, to, amount);
    }

    function withdrawUsdt(address to, uint256 amount) external onlyOwner {
        usdt.safeTransfer(to, amount);
        emit Withdrawn(CUR_USDT, to, amount);
    }

    // ───────────────────────────── views ─────────────────────────────

    function tierCount() external view returns (uint8) {
        return uint8(_tiers.length);
    }

    function getTier(uint8 tier) external view returns (Tier memory) {
        require(tier < _tiers.length, "bad tier");
        return _tiers[tier];
    }

    function getCatalogue() external view returns (uint8[] memory) {
        return _catalogue;
    }

    function getValues() external view returns (uint256[5] memory kub, uint256[5] memory usd) {
        return (_valueKub, _valueUsdt);
    }

    function quote(uint8 tier) external view returns (uint256 priceKub, uint256 priceUsdt, uint256 entropyFee) {
        require(tier < _tiers.length, "bad tier");
        Tier memory t = _tiers[tier];
        return (t.priceKub, t.priceUsdt, entropy.fee(t.cbGas));
    }

    /// @notice Average return of a pack if every card is sold back, out of 10,000.
    function returnToPlayerBps(uint8 tier, uint8 currency) external view returns (uint256) {
        require(tier < _tiers.length, "bad tier");
        Tier memory t = _tiers[tier];
        uint256[5] memory v = currency == CUR_KUB ? _valueKub : _valueUsdt;
        uint256 price = currency == CUR_KUB ? t.priceKub : t.priceUsdt;
        if (price == 0) return 0;
        uint256 ev;
        for (uint256 i = 0; i < t.cards; i++) {
            uint8 floor_ = i == uint256(t.cards) - 1 ? t.guaranteedRarity : 0;
            uint256 s = _oddsFrom(t.oddsBps, floor_);
            uint256 e;
            for (uint8 r = floor_; r < RARITIES; r++) e += uint256(t.oddsBps[r]) * v[r];
            ev += (e * 1e18) / s;
        }
        return (ev * 10_000) / (price * 1e18);
    }

    function packInfo(uint256 packId) external view returns (Pack memory) {
        return _packs[packId];
    }

    function packCards(uint256 packId) external view returns (Card[] memory out) {
        Pack memory p = _packs[packId];
        if (p.status != ST_OPENED && p.status != ST_EXPIRED) return out;
        out = new Card[](p.cards);
        for (uint256 i = 0; i < p.cards; i++) out[i] = cardInfo(p.firstTokenId + i);
    }

    function cardInfo(uint256 tokenId) public view returns (Card memory) {
        CardData memory c = _cards[tokenId];
        return Card(tokenId, c.cardId, c.rarity, c.serial, c.currency, c.value, _ownerOf(tokenId));
    }

    /// @notice The player's whole collection in one call (scans all tokens; fine for a game this size).
    function cardsOf(address player) external view returns (Card[] memory out) {
        uint256 n = balanceOf(player);
        out = new Card[](n);
        uint256 k;
        for (uint256 id = 1; id < nextTokenId && k < n; id++) {
            if (_ownerOf(id) == player) out[k++] = cardInfo(id);
        }
    }

    function recentPulls() external view returns (Pull[] memory out) {
        uint256 n = _feedCount < FEED_SIZE ? _feedCount : FEED_SIZE;
        out = new Pull[](n);
        for (uint256 i = 0; i < n; i++) out[i] = _feed[(_feedCount - 1 - i) % FEED_SIZE];
    }

    function treasury() external view returns (uint256 kub, uint256 usd) {
        return (address(this).balance, usdt.balanceOf(address(this)));
    }

    function playerStats(address player) external view returns (Stats memory) {
        StatsData memory s = _stats[player];
        uint32 today = uint32(block.timestamp / 1 days);
        uint32 streak = (s.lastDay + 1 >= today) ? s.streak : 0;
        return Stats(s.packsOpened, s.cardsSold, s.xp, streak, s.bestStreak, s.bestRarity);
    }

    function _baseURI() internal view override returns (string memory) {
        return _base;
    }
}
