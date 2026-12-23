// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

/**
 * @title DemoStore
 * @notice Example of a third-party shop a device can buy from. It knows nothing about Electrorex:
 *         whoever pays the price gets an NFT as proof of purchase, whether it is a person or a board.
 */
contract DemoStore is ERC721 {
    struct Item {
        string name;
        uint256 price;
        uint256 stock;
    }

    address public immutable seller;
    Item[] public items;
    uint256 public totalSold;
    mapping(uint256 receiptId => uint256 itemId) public itemOf;

    event ItemAdded(uint256 indexed itemId, string name, uint256 price, uint256 stock);
    event Purchased(address indexed buyer, uint256 indexed itemId, uint256 indexed receiptId, uint256 price);

    constructor(address seller_) ERC721("Electrorex Demo Store", "DEMO") {
        seller = seller_;
    }

    function addItem(string calldata name, uint256 price, uint256 stock) external returns (uint256 itemId) {
        require(msg.sender == seller, "only the seller can add items");
        itemId = items.length;
        items.push(Item(name, price, stock));
        emit ItemAdded(itemId, name, price, stock);
    }

    function priceOf(uint256 itemId) external view returns (uint256) {
        require(itemId < items.length, "that item does not exist");
        return items[itemId].price;
    }

    /// @notice Buys one unit by sending exactly its price. The receipt NFT goes to the buyer.
    function buy(uint256 itemId) external payable returns (uint256 receiptId) {
        // Plain-text reasons, so a buyer without a screen can log something a person understands.
        require(itemId < items.length, "that item does not exist");
        Item storage item = items[itemId];
        require(item.stock > 0, "sold out");
        require(msg.value == item.price, "wrong price");

        item.stock -= 1;
        receiptId = ++totalSold;
        itemOf[receiptId] = itemId;
        emit Purchased(msg.sender, itemId, receiptId, msg.value);
        _safeMint(msg.sender, receiptId);
    }

    /// @notice Sends the sales to the seller. Anyone may trigger it.
    function withdraw() external {
        Address.sendValue(payable(seller), address(this).balance);
    }
}
