-- CreateTable
CREATE TABLE `MenuUser` (
    `id` VARCHAR(191) NOT NULL,
    `keyHash` VARCHAR(64) NULL,
    `userId` VARCHAR(191) NULL,
    `limit` VARCHAR(10) NOT NULL DEFAULT 'none',
    `limitLocked` BOOLEAN NOT NULL DEFAULT false,
    `reportMuted` BOOLEAN NOT NULL DEFAULT false,
    `reportsClearedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `MenuUser_keyHash_key`(`keyHash`),
    UNIQUE INDEX `MenuUser_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MenuQuestion` (
    `id` VARCHAR(191) NOT NULL,
    `askerId` VARCHAR(191) NOT NULL,
    `meal` VARCHAR(10) NOT NULL,
    `answerCount` INTEGER NOT NULL DEFAULT 0,
    `closedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MenuQuestion_createdAt_answerCount_idx`(`createdAt`, `answerCount`),
    INDEX `MenuQuestion_askerId_createdAt_idx`(`askerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MenuAnswer` (
    `id` VARCHAR(191) NOT NULL,
    `questionId` VARCHAR(191) NOT NULL,
    `answererId` VARCHAR(191) NOT NULL,
    `menu` VARCHAR(12) NOT NULL,
    `menuKey` VARCHAR(12) NOT NULL,
    `comment` VARCHAR(30) NULL,
    `openedAt` DATETIME(3) NULL,
    `pickedAt` DATETIME(3) NULL,
    `hidden` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MenuAnswer_questionId_idx`(`questionId`),
    INDEX `MenuAnswer_answererId_createdAt_idx`(`answererId`, `createdAt`),
    INDEX `MenuAnswer_hidden_createdAt_idx`(`hidden`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MenuReport` (
    `id` VARCHAR(191) NOT NULL,
    `answerId` VARCHAR(191) NOT NULL,
    `reporterId` VARCHAR(191) NOT NULL,
    `reason` VARCHAR(10) NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'open',
    `reviewedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `MenuReport_answerId_key`(`answerId`),
    INDEX `MenuReport_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `MenuReport_reporterId_createdAt_idx`(`reporterId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `MenuUser` ADD CONSTRAINT `MenuUser_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MenuQuestion` ADD CONSTRAINT `MenuQuestion_askerId_fkey` FOREIGN KEY (`askerId`) REFERENCES `MenuUser`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MenuAnswer` ADD CONSTRAINT `MenuAnswer_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `MenuQuestion`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MenuAnswer` ADD CONSTRAINT `MenuAnswer_answererId_fkey` FOREIGN KEY (`answererId`) REFERENCES `MenuUser`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MenuReport` ADD CONSTRAINT `MenuReport_answerId_fkey` FOREIGN KEY (`answerId`) REFERENCES `MenuAnswer`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MenuReport` ADD CONSTRAINT `MenuReport_reporterId_fkey` FOREIGN KEY (`reporterId`) REFERENCES `MenuUser`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
