-- AlterTable
ALTER TABLE `Tenant` ADD COLUMN `status` ENUM('ACTIVE', 'PAUSED') NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- AlterTable
ALTER TABLE `User` ADD COLUMN `displayName` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `Membership` ADD COLUMN `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `status` ENUM('ACTIVE', 'SUSPENDED', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- AlterTable
ALTER TABLE `MfaCredential` ADD COLUMN `pendingCipher` VARCHAR(255) NULL,
    ADD COLUMN `pendingExpiresAt` DATETIME(3) NULL,
    ADD COLUMN `pendingSessionId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `Membership_tenantId_status_idx` ON `Membership`(`tenantId`, `status`);
