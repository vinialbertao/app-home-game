import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Screen } from './Screen';

/**
 * Guarda o grupo do jogo enquanto ele existe: depois de excluído o servidor não diz mais de que grupo ele era,
 * e o botão "Voltar para o grupo" precisa saber.
 */
export function useRememberGroup(groupId: string | undefined): string | null {
  const [remembered, setRemembered] = useState<string | null>(groupId ?? null);
  if (groupId && groupId !== remembered) setRemembered(groupId);
  return remembered;
}

/** Tela que aparece para todo mundo quando o host (ou o admin) exclui o jogo. */
export function GameDeleted({ groupId, label = 'jogo' }: { groupId: string | null; label?: string }) {
  return (
    <Screen>
      <EmptyState
        title={`Este ${label} foi excluído`}
        message="O host ou o admin do grupo excluiu. Nada dele fica no histórico."
        action={
          <Button
            title={groupId ? 'Voltar para o grupo' : 'Voltar'}
            onPress={() =>
              groupId ? router.dismissTo({ pathname: '/groups/[groupId]', params: { groupId } }) : router.dismissAll()
            }
          />
        }
      />
    </Screen>
  );
}
