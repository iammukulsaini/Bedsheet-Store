-- AlterEnum
ALTER TYPE "ShipmentStatus" ADD VALUE 'PACKED';
ALTER TYPE "ShipmentStatus" ADD VALUE 'OUT_FOR_DELIVERY';

-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "breadthCm" INTEGER,
ADD COLUMN     "carrierOrderId" TEXT,
ADD COLUMN     "carrierShipmentId" TEXT,
ADD COLUMN     "dispatchAttemptKey" TEXT,
ADD COLUMN     "dispatchedBy" TEXT,
ADD COLUMN     "heightCm" INTEGER,
ADD COLUMN     "labelUrl" TEXT,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lengthCm" INTEGER,
ADD COLUMN     "packedAt" TIMESTAMP(3),
ADD COLUMN     "packedBy" TEXT,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "weightKg" DECIMAL(6,2);

-- CreateTable
CREATE TABLE "ShipmentEvent" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT,
    "orderId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "statusAfter" "ShipmentStatus",
    "actor" TEXT,
    "location" TEXT,
    "note" TEXT,
    "occurredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentEvent_externalEventId_key" ON "ShipmentEvent"("externalEventId");

-- CreateIndex
CREATE INDEX "ShipmentEvent_orderId_createdAt_idx" ON "ShipmentEvent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentEvent_shipmentId_createdAt_idx" ON "ShipmentEvent"("shipmentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_dispatchAttemptKey_key" ON "Shipment"("dispatchAttemptKey");

-- CreateIndex
CREATE INDEX "Shipment_provider_carrierOrderId_idx" ON "Shipment"("provider", "carrierOrderId");

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
