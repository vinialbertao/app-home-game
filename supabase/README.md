# Banco de dados (Supabase)

Projeto `app-home-game` (ref `nwtaxbfngcaetblpknnk`, região `sa-east-1`).

- `migrations/`: cada mudança no banco, em ordem. O nome de cada arquivo é a versão registrada no
  Supabase (`list_migrations`). Nunca edite uma migration já aplicada: crie uma nova.
- `tests/*.sql`: testes das regras de segurança (`rls_test.sql` geral, `cash_contagem_test.sql`,
  `excluir_jogo_test.sql`, `remover_do_grupo_test.sql`, `voltar_para_o_grupo_test.sql`,
  `torneio_mesas_test.sql`, `torneio_caiu_test.sql`, `torneio_addon_atrasado_test.sql`, `torneio_atrasado_membro_test.sql`, `relogio_da_jogada_test.sql`, `contagem_de_fichas_test.sql`, `torneio_resultado_test.sql`). Rode no SQL Editor do Supabase (ou peça ao
  Claude). O resultado certo é o erro `TESTES_OK: N verificações`; ele desfaz tudo que criou.
- Depois de mudar o banco, gere de novo `src/services/database.types.ts`.
