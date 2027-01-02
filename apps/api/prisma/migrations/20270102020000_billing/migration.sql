-- AlterTable
ALTER TABLE `Subscription` ADD COLUMN `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `firstPaidAt` DATETIME(3) NULL,
    ADD COLUMN `paymentMode` VARCHAR(16) NULL,
    ADD COLUMN `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- CreateTable
CREATE TABLE `BillingOrder` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `idempotencyKey` VARCHAR(64) NOT NULL,
    `planCode` VARCHAR(32) NOT NULL,
    `cycle` VARCHAR(16) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'THB',
    `subtotalMinor` INTEGER NOT NULL,
    `discountRate` INTEGER NOT NULL,
    `discountMinor` INTEGER NOT NULL,
    `beforeVatMinor` INTEGER NOT NULL,
    `vatMinor` INTEGER NOT NULL,
    `totalMinor` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'PAID', 'FAILED', 'CANCELED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `provider` VARCHAR(16) NOT NULL DEFAULT 'SANDBOX',
    `expiresAt` DATETIME(3) NOT NULL,
    `paidAt` DATETIME(3) NULL,
    `periodStart` DATETIME(3) NULL,
    `periodEnd` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `BillingOrder_tenantId_status_expiresAt_idx`(`tenantId`, `status`, `expiresAt`),
    INDEX `BillingOrder_tenantId_createdAt_id_idx`(`tenantId`, `createdAt`, `id`),
    UNIQUE INDEX `BillingOrder_tenantId_idempotencyKey_key`(`tenantId`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BillingPayment` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(16) NOT NULL,
    `providerReference` VARCHAR(80) NOT NULL,
    `outcome` VARCHAR(16) NOT NULL,
    `amountMinor` INTEGER NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BillingPayment_orderId_key`(`orderId`),
    UNIQUE INDEX `BillingPayment_providerReference_key`(`providerReference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BillingInvoice` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `number` VARCHAR(80) NOT NULL,
    `issuedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BillingInvoice_orderId_key`(`orderId`),
    UNIQUE INDEX `BillingInvoice_number_key`(`number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `BillingOrder` ADD CONSTRAINT `BillingOrder_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BillingPayment` ADD CONSTRAINT `BillingPayment_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `BillingOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BillingInvoice` ADD CONSTRAINT `BillingInvoice_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `BillingOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
