-- AlterTable
ALTER TABLE "conversas_bot" ADD COLUMN     "atendenteSolicitadoEm" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "conversas_lidas" (
    "id" UUID NOT NULL,
    "estabelecimentoId" UUID NOT NULL,
    "telefone" TEXT NOT NULL,
    "lidaEm" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conversas_lidas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversas_lidas_estabelecimentoId_telefone_key" ON "conversas_lidas"("estabelecimentoId", "telefone");

-- AddForeignKey
ALTER TABLE "conversas_lidas" ADD CONSTRAINT "conversas_lidas_estabelecimentoId_fkey" FOREIGN KEY ("estabelecimentoId") REFERENCES "estabelecimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- BACKFILL: toda conversa que já existe nasce lida. Sem isto, o histórico inteiro apareceria como não lido na primeira abertura.
INSERT INTO "conversas_lidas" ("id", "estabelecimentoId", "telefone", "lidaEm")
SELECT gen_random_uuid(), c."estabelecimentoId", c."telefone", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "estabelecimentoId", "telefone" FROM "mensagens_log") AS c
ON CONFLICT ("estabelecimentoId", "telefone") DO NOTHING;
