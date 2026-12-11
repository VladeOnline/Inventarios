CREATE TABLE `InventoryCount` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `note` VARCHAR(500) NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `InventoryCountItem` (
  `countId` INTEGER NOT NULL,
  `productId` INTEGER NOT NULL,
  `locationId` INTEGER NOT NULL,
  `quantity` DECIMAL(14,3) NOT NULL,
  `productName` VARCHAR(191) NOT NULL,
  `productUnit` VARCHAR(50) NOT NULL,
  `locationName` VARCHAR(191) NOT NULL,
  PRIMARY KEY (`countId`, `productId`, `locationId`),
  CONSTRAINT `InventoryCountItem_countId_fkey` FOREIGN KEY (`countId`) REFERENCES `InventoryCount` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `InventoryCountItem_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `InventoryCountItem_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
