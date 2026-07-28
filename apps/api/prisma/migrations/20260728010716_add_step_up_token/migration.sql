-- CreateTable
CREATE TABLE "StepUpToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StepUpToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StepUpToken_tokenHash_idx" ON "StepUpToken"("tokenHash");

-- AddForeignKey
ALTER TABLE "StepUpToken" ADD CONSTRAINT "StepUpToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
