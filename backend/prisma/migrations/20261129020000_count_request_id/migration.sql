ALTER TABLE `InventoryCount` ADD COLUMN `requestId` VARCHAR(191) NULL;
CREATE UNIQUE INDEX `InventoryCount_requestId_key` ON `InventoryCount`(`requestId`);
