-- Existing balances and movement history are preserved in a separate location.
CREATE TABLE `Location` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(191) NOT NULL,
  `active` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `Location_name_key`(`name`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ProductStock` (
  `productId` INTEGER NOT NULL,
  `locationId` INTEGER NOT NULL,
  `quantity` DECIMAL(14,3) NOT NULL DEFAULT 0,
  PRIMARY KEY (`productId`, `locationId`),
  CONSTRAINT `ProductStock_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `ProductStock_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `Location` (`name`) VALUES ('Casa'), ('Orotina'), ('Cooparroz');
INSERT INTO `Location` (`name`) SELECT 'Sin asignar' WHERE EXISTS (SELECT 1 FROM `Product` WHERE `stock` <> 0) OR EXISTS (SELECT 1 FROM `Movement`);
INSERT INTO `ProductStock` (`productId`, `locationId`, `quantity`)
SELECT p.`id`, l.`id`, p.`stock` FROM `Product` p JOIN `Location` l ON l.`name` = 'Sin asignar' WHERE p.`stock` <> 0;
ALTER TABLE `Movement` ADD COLUMN `locationId` INTEGER NULL;
UPDATE `Movement` m JOIN `Location` l ON l.`name` = 'Sin asignar' SET m.`locationId` = l.`id`;
ALTER TABLE `Movement` MODIFY `locationId` INTEGER NOT NULL;
ALTER TABLE `Movement` ADD CONSTRAINT `Movement_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
