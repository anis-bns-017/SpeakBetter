-- CreateTable
CREATE TABLE "DirectCall" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "callerId" TEXT NOT NULL,
    "calleeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RINGING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "DirectCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DirectCall_callerId_status_idx" ON "DirectCall"("callerId", "status");

-- CreateIndex
CREATE INDEX "DirectCall_calleeId_status_idx" ON "DirectCall"("calleeId", "status");

-- CreateIndex
CREATE INDEX "DirectCall_chatId_createdAt_idx" ON "DirectCall"("chatId", "createdAt");

-- AddForeignKey
ALTER TABLE "DirectCall" ADD CONSTRAINT "DirectCall_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectCall" ADD CONSTRAINT "DirectCall_callerId_fkey" FOREIGN KEY ("callerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectCall" ADD CONSTRAINT "DirectCall_calleeId_fkey" FOREIGN KEY ("calleeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
