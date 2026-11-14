-- CreateTable
CREATE TABLE "fluxos_bot" (
    "id" UUID NOT NULL,
    "estabelecimentoId" UUID NOT NULL,
    "rascunho" JSONB,
    "publicado" JSONB,
    "publicadoEm" TIMESTAMPTZ(3),
    "atualizadoEm" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fluxos_bot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fluxos_bot_estabelecimentoId_key" ON "fluxos_bot"("estabelecimentoId");

-- AddForeignKey
ALTER TABLE "fluxos_bot" ADD CONSTRAINT "fluxos_bot_estabelecimentoId_fkey" FOREIGN KEY ("estabelecimentoId") REFERENCES "estabelecimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
