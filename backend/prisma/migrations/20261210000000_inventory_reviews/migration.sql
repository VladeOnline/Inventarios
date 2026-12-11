CREATE TABLE `InventoryReview` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `requestId` VARCHAR(191) NOT NULL,
  `productId` INTEGER NOT NULL,
  `locationId` INTEGER NOT NULL,
  `productName` VARCHAR(191) NOT NULL,
  `productUnit` VARCHAR(50) NOT NULL,
  `locationName` VARCHAR(191) NOT NULL,
  `quantity` DECIMAL(14,3) NOT NULL,
  `systemQuantity` DECIMAL(14,3) NOT NULL,
  `previousQuantity` DECIMAL(14,3) NULL,
  `previousAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `InventoryReview_requestId_key`(`requestId`),
  INDEX `InventoryReview_productId_locationId_id_idx`(`productId`, `locationId`, `id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `InventoryReview_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `InventoryReview_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
