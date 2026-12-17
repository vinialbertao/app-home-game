import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  ChipCountCard,
  EmptyState,
  FormMessage,
  LoadingState,
  MoneyField,
  NumberField,
  PrizeEditor,
  Screen,
  SegmentedControl,
  TextField,
} from '@/components';
import { formatChipValue } from '@/lib/kit';
import { DEFAULT_CHIP_COUNT } from '@/lib/chipCount';
import { formatBRL, type Cents } from '@/lib/money';
import { checkPrizePercents } from '@/lib/prizes';
import {
  ADDON_MULTIPLIER,
  checkStructure,
  generateStructure,
  levelNumbers,
  placeBreaks,
  resizeLevels,
  stackTotal,
  structureMinutes,
  type KitChip,
  type StructureLevel,
} from '@/lib/structure';
import {
  addonBreakMinutes,
  checkKit,
  checkSettings,
  DEFAULT_BREAKS,
  draftFromGenerated,
  entryStacks,
  estimatedPool,
  markAddonBreak,
  recomputeEntries,
  type BreakSettings,
  type SetupInput,
  type TournamentDraft,
  type TournamentSettings,
} from '@/lib/tournament';
import { useGroup } from '@/services/groups';
import { useGroupKit } from '@/services/kits';
import { usePlayers } from '@/services/players';
import { setPendingTournament } from '@/services/tournamentDraft';
import { useDeleteStructure, useGroupStructures, useSaveStructure, type SavedStructure } from '@/services/structures';
import { colors, radius, spacing } from '@/theme';

/** Opções de "intervalo a cada" (minutos de jogo; 'none' = sem intervalo). */
type BreakEvery = 'none' | '60' | '90' | '120' | '180';
const BREAK_OPTIONS: { value: BreakEvery; label: string }[] = [
  { value: 'none', label: 'Sem' },
  { value: '60', label: '1h' },
  { value: '90', label: '1h30' },
  { value: '120', label: '2h' },
  { value: '180', label: '3h' },
];
const toBreakEvery = (minutes: number | null): BreakEvery =>
  minutes === null ? 'none' : (BREAK_OPTIONS.find((o) => o.value === String(minutes))?.value ?? '60');
const fromBreakEvery = (value: BreakEvery): number | null => (value === 'none' ? null : Number(value));

/** Quantas linhas da lista de níveis aparecem antes de tocar em "Ver todos". */
const LEVELS_PREVIEW = 5;

/** Minutos de cada nível ('other' = a pessoa digita). */
type LevelTime = '10' | '15' | '20' | '30' | 'other';
const LEVEL_TIME_OPTIONS: { value: LevelTime; label: string }[] = [
  { value: '10', label: '10 min' },
  { value: '15', label: '15 min' },
  { value: '20', label: '20 min' },
  { value: '30', label: '30 min' },
  { value: 'other', label: 'Outro' },
];

type Editing = { draft: TournamentDraft; warnings: string[]; savedId: string | null; name: string };

/**
 * Torneio, parte 5a: o host diz quantos jogadores, buy-in, rebuy, add-on e duração; o app gera a estrutura
 * (stack, níveis, intervalos, color up, premiação e relógio da jogada). Tudo editável e pode ser salvo no grupo.
 */
export default function TournamentScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const group = useGroup(groupId);
  const kit = useGroupKit(groupId, 'tournament', group.data?.tournamentKitId);
  const players = usePlayers(groupId);
  const structures = useGroupStructures(groupId);
  const [editing, setEditing] = useState<Editing | null>(null);

  if (!group.data || kit.data === undefined || !players.data) {
    return (
      <Screen>
        <LoadingState error={group.error ?? kit.error ?? players.error} onRetry={() => group.refetch()} />
      </Screen>
    );
  }

  if (!kit.data) {
    const isAdmin = group.data.role === 'admin';
    return (
      <Screen>
        <EmptyState
          title="Falta o kit do torneio"
          message={
            isAdmin
              ? 'Cadastre as fichas do torneio (cor, valor em pontos e quantidade) para o app montar a estrutura.'
              : 'Peça para o admin do grupo cadastrar o kit do torneio.'
          }
          action={
            isAdmin ? (
              <Button
                title="Cadastrar kit do torneio"
                onPress={() =>
                  router.replace({ pathname: '/groups/[groupId]/kit', params: { groupId, kind: 'tournament' } })
                }
              />
            ) : undefined
          }
        />
      </Screen>
    );
  }

  const kitChips: KitChip[] = kit.data.denominations.map((d) => ({
    color: d.color,
    value: d.value,
    quantity: d.quantity,
  }));

  if (editing) {
    return <DraftEditor groupId={groupId} kit={kitChips} initial={editing} onBack={() => setEditing(null)} />;
  }

  return (
    <SetupForm
      kit={kitChips}
      activePlayers={players.data.filter((p) => p.active).length}
      saved={structures.data ?? []}
      groupId={groupId}
      onReady={setEditing}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Passo 1: o que o host sabe antes do torneio

function SetupForm({
  kit,
  activePlayers,
  saved,
  groupId,
  onReady,
}: {
  kit: KitChip[];
  activePlayers: number;
  saved: SavedStructure[];
  groupId: string;
  onReady: (editing: Editing) => void;
}) {
  const deleteStructure = useDeleteStructure(groupId);
  const [players, setPlayers] = useState<number | null>(Math.max(2, activePlayers));
  const [buyin, setBuyin] = useState<Cents | null>(5000);
  const [rebuy, setRebuy] = useState<'yes' | 'no'>('yes');
  const [maxRebuys, setMaxRebuys] = useState<number | null>(null);
  const [addon, setAddon] = useState<'yes' | 'no'>('yes');
  const [addonValue, setAddonValue] = useState<Cents | null>(5000);
  const [levelTime, setLevelTime] = useState<LevelTime>('20');
  const [otherMinutes, setOtherMinutes] = useState<number | null>(null);
  const [breakEvery, setBreakEvery] = useState<BreakEvery>('60');
  const [breakMinutes, setBreakMinutes] = useState<number | null>(DEFAULT_BREAKS.minutes);
  const [error, setError] = useState<string | null>(null);

  function generate() {
    if (!players || players < 2) return setError('O torneio precisa de pelo menos 2 jogadores.');
    if (!buyin || buyin <= 0) return setError('Digite o valor do buy-in, como 50.');
    const levelMinutes = levelTime === 'other' ? otherMinutes : Number(levelTime);
    if (!levelMinutes || levelMinutes < 5 || levelMinutes > 60) return setError('Cada nível dura de 5 a 60 minutos.');
    if (addon === 'yes' && (!addonValue || addonValue <= 0)) return setError('Digite o valor do add-on.');
    if ((breakEvery !== 'none' || addon === 'yes') && (!breakMinutes || breakMinutes < 1 || breakMinutes > 120))
      return setError('Cada intervalo dura de 1 a 120 minutos.');
    setError(null);
    const breaks: BreakSettings = {
      everyMinutes: fromBreakEvery(breakEvery),
      minutes: breakMinutes ?? DEFAULT_BREAKS.minutes,
    };

    const input: SetupInput = {
      players,
      buyinCents: buyin,
      rebuy: { enabled: rebuy === 'yes', maxPerPlayer: rebuy === 'yes' ? maxRebuys : null },
      addon: { enabled: addon === 'yes', cents: addon === 'yes' ? (addonValue ?? 0) : 0 },
      levelMinutes,
      breaks,
    };
    const generated = generateStructure({
      players,
      kit,
      levelMinutes,
      breakEveryMinutes: breaks.everyMinutes,
      breakMinutes: breaks.minutes,
      rebuy: input.rebuy,
      addon: { enabled: input.addon.enabled },
    });
    if (generated.levels.length === 0) return setError(generated.warnings.join(' '));
    onReady({ draft: draftFromGenerated(input, generated), warnings: generated.warnings, savedId: null, name: '' });
  }

  function confirmDelete(structure: SavedStructure) {
    Alert.alert('Apagar estrutura?', `"${structure.name}" sai da lista de estruturas do grupo.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar',
        style: 'destructive',
        onPress: () => deleteStructure.mutate(structure.id, { onError: (e) => setError(e.message) }),
      },
    ]);
  }

  return (
    <Screen footer={<Button title="Gerar estrutura" onPress={generate} />}>
      {saved.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="heading">Estruturas do grupo</AppText>
          {saved.map((structure) => (
            <Card
              key={structure.id}
              accessibilityLabel={`Abrir estrutura ${structure.name}`}
              onPress={() => onReady({ draft: structure, warnings: [], savedId: structure.id, name: structure.name })}
            >
              <View style={styles.row}>
                <View style={styles.flex}>
                  <AppText variant="label">{structure.name}</AppText>
                  <AppText variant="caption">
                    {structure.settings.players} jogadores · buy-in {formatBRL(structure.settings.buyinCents)} · stack{' '}
                    {formatChipValue(structure.settings.startingStack)}
                  </AppText>
                </View>
                <Button title="Apagar" variant="ghost" compact onPress={() => confirmDelete(structure)} />
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="heading">Novo torneio</AppText>
        <AppText variant="caption">
          O app monta a estrutura com o kit do torneio do grupo. Depois você ajusta tudo.
        </AppText>
        <NumberField label="Quantos jogadores" value={players} onChange={setPlayers} />
        <MoneyField label="Buy-in (R$)" value={buyin} onChange={setBuyin} hint="O rebuy tem o mesmo valor." />

        <AppText variant="label">Rebuy</AppText>
        <SegmentedControl
          accessibilityLabel="Tem rebuy"
          options={[
            { value: 'yes', label: 'Com rebuy' },
            { value: 'no', label: 'Sem rebuy' },
          ]}
          value={rebuy}
          onChange={setRebuy}
        />
        {rebuy === 'yes' ? (
          <NumberField
            label="Máximo de rebuys por pessoa"
            value={maxRebuys}
            onChange={setMaxRebuys}
            placeholder="Sem limite"
            hint="Deixe vazio para não ter limite."
          />
        ) : null}

        <AppText variant="label">Add-on</AppText>
        <SegmentedControl
          accessibilityLabel="Tem add-on"
          options={[
            { value: 'yes', label: 'Com add-on' },
            { value: 'no', label: 'Sem add-on' },
          ]}
          value={addon}
          onChange={setAddon}
        />
        {addon === 'yes' ? (
          <MoneyField label="Valor do add-on (R$)" value={addonValue} onChange={setAddonValue} />
        ) : null}

        <AppText variant="label">Tempo de cada nível</AppText>
        <SegmentedControl
          accessibilityLabel="Tempo de cada nível"
          options={LEVEL_TIME_OPTIONS}
          value={levelTime}
          onChange={setLevelTime}
        />
        {levelTime === 'other' ? (
          <NumberField label="Minutos de cada nível" value={otherMinutes} onChange={setOtherMinutes} placeholder="25" />
        ) : null}
        <AppText variant="caption">
          O torneio dura o que precisar: os blinds sobem a cada nível até sobrar um jogador.
        </AppText>

        <AppText variant="label">Intervalo a cada</AppText>
        <SegmentedControl
          accessibilityLabel="Intervalo a cada quantas horas"
          options={BREAK_OPTIONS}
          value={breakEvery}
          onChange={setBreakEvery}
        />
        {breakEvery !== 'none' || addon === 'yes' ? (
          <NumberField
            label={breakEvery !== 'none' ? 'Minutos de cada intervalo' : 'Minutos do intervalo do add-on'}
            value={breakMinutes}
            onChange={setBreakMinutes}
            hint={
              breakEvery === 'none' ? 'Sem intervalos, só tem o do add-on, logo depois do período de rebuy.' : undefined
            }
          />
        ) : null}
      </View>
      <FormMessage message={error} />
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Passo 2: estrutura gerada, tudo editável

function DraftEditor({
  groupId,
  kit,
  initial,
  onBack,
}: {
  groupId: string;
  kit: KitChip[];
  initial: Editing;
  onBack: () => void;
}) {
  const save = useSaveStructure(groupId);
  const [draft, setDraft] = useState(initial.draft);
  const [savedId, setSavedId] = useState(initial.savedId);
  const [name, setName] = useState(initial.name);
  const [openRow, setOpenRow] = useState<number | null>(null);
  // Jogadores, buy-in, rebuy, add-on e intervalos já vieram da primeira tela: aqui ficam num resumo.
  const [editEntries, setEditEntries] = useState(false);
  // A lista de níveis começa resumida (só os primeiros) para a tela não ficar enorme.
  const [showAllLevels, setShowAllLevels] = useState(false);
  const [levelMinutesInput, setLevelMinutesInput] = useState<number | null>(initial.draft.settings.levelMinutes);

  const { settings, levels } = draft;
  const numbers = levelNumbers(levels);
  const levelCount = numbers.filter((n) => n !== null).length;

  function setSettings(changes: Partial<TournamentSettings>) {
    setDraft((current) => {
      const next = { ...current.settings, ...changes };
      return {
        settings: next,
        levels: markAddonBreak(current.levels, next.rebuy.untilLevel, next.addon.enabled, {
          insert: true,
          moveExisting: noRegularBreaks(next),
        }),
      };
    });
  }

  function setLevels(update: (levels: StructureLevel[]) => StructureLevel[]) {
    setDraft((current) => ({
      ...current,
      levels: markAddonBreak(
        update(current.levels),
        current.settings.rebuy.untilLevel,
        current.settings.addon.enabled,
        { insert: true, moveExisting: noRegularBreaks(current.settings) },
      ),
    }));
  }

  const breaks = settings.breaks ?? DEFAULT_BREAKS;

  /** Muda "intervalo a cada" ou a duração: refaz todos os intervalos da lista de níveis. */
  function setBreaks(next: BreakSettings) {
    setDraft((current) => {
      const nextSettings = { ...current.settings, breaks: next };
      if (next.minutes < 1 || next.minutes > 120) return { ...current, settings: nextSettings };
      return {
        settings: nextSettings,
        levels: markAddonBreak(
          placeBreaks(current.levels, next.everyMinutes, next.minutes),
          nextSettings.rebuy.untilLevel,
          nextSettings.addon.enabled,
          { insert: true, minutes: addonBreakMinutes(current.levels) ?? next.minutes },
        ),
      };
    });
    setOpenRow(null);
  }

  /** Todos os níveis com o mesmo tempo; os intervalos são refeitos para o novo tempo de jogo. */
  function applyLevelMinutes(minutes: number) {
    setDraft((current) => {
      const nextSettings = { ...current.settings, levelMinutes: minutes };
      const every = (current.settings.breaks ?? DEFAULT_BREAKS).everyMinutes;
      const resized = resizeLevels(current.levels, minutes);
      const placed =
        every === null ? resized : placeBreaks(resized, every, (current.settings.breaks ?? DEFAULT_BREAKS).minutes);
      return {
        settings: nextSettings,
        levels: markAddonBreak(placed, nextSettings.rebuy.untilLevel, nextSettings.addon.enabled, {
          insert: true,
          minutes: addonBreakMinutes(current.levels),
          moveExisting: noRegularBreaks(nextSettings),
        }),
      };
    });
    setOpenRow(null);
  }

  function confirmLevelMinutes() {
    const minutes = levelMinutesInput;
    if (!minutes || minutes < 1 || minutes > 240) {
      return showProblems(['Cada nível dura de 1 a 240 minutos.']);
    }
    Alert.alert(`Níveis de ${minutes} minutos?`, 'Todos os níveis passam a ter esse tempo. Os blinds não mudam.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Mudar', onPress: () => applyLevelMinutes(minutes) },
    ]);
  }

  // Muda quando o app refaz as fichas do rebuy e do add-on (os campos começam de novo com os números novos).
  const [entriesVersion, setEntriesVersion] = useState(0);

  function setStackCount(index: number, count: number | null) {
    const stack = settings.stack.map((chip, i) => (i === index ? { ...chip, count: count ?? 0 } : chip));
    const total = stackTotal(stack);
    // O rebuy vale o stack inicial e o add-on 4 vezes ele: as fichas dos dois são refeitas.
    setSettings({
      stack,
      startingStack: total,
      ...recomputeEntries(kit, { ...settings, stack, startingStack: total }),
    });
    setEntriesVersion((v) => v + 1);
  }

  function setRebuyCount(index: number, count: number | null) {
    const rebuyStack = entries.rebuy.map((chip, i) => (i === index ? { ...chip, count: count ?? 0 } : chip));
    setSettings({ rebuyStack });
  }

  function setAddonCount(index: number, count: number | null) {
    const addonStack = (entries.addon ?? settings.stack.map((c) => ({ ...c, count: 0 }))).map((chip, i) =>
      i === index ? { ...chip, count: count ?? 0 } : chip,
    );
    setSettings({ addonStack, addon: { ...settings.addon, chips: stackTotal(addonStack) } });
  }

  function remakeEntries() {
    setSettings(recomputeEntries(kit, settings));
    setEntriesVersion((v) => v + 1);
  }

  function addLevel() {
    setLevels((current) => {
      const last = [...current].reverse().find((l) => l.kind === 'level');
      const bigBlind = last && last.kind === 'level' ? last.bigBlind * 2 : 100;
      return [
        ...current,
        { kind: 'level', smallBlind: bigBlind / 2, bigBlind, ante: 0, minutes: settings.levelMinutes },
      ];
    });
    setOpenRow(levels.length);
    setShowAllLevels(true);
  }

  function addBreak() {
    setLevels((current) => [...current, { kind: 'break', minutes: 10, colorUp: null, addon: false }]);
    setOpenRow(levels.length);
    setShowAllLevels(true);
  }

  const kitCheck = checkKit(kit, settings);

  /** Os problemas aparecem num alerta: os botões ficam fixos embaixo e o fim da tela pode estar longe. */
  function showProblems(problems: string[]) {
    Alert.alert('Confira a estrutura', problems.join('\n\n'));
  }

  function saveStructure() {
    const problems = [...checkStructure(levels), ...checkSettings(settings, levelCount)];
    if (kitCheck.blocking) problems.push(kitCheck.blocking);
    const prizeProblem = checkPrizePercents(settings.prizePercents);
    if (prizeProblem) problems.push(prizeProblem);
    if (!name.trim()) problems.push('Dê um nome para a estrutura, como "Torneio de sexta".');
    if (problems.length) return showProblems(problems);
    if (kitCheck.warning) {
      Alert.alert('Pode faltar ficha', `${kitCheck.warning}\n\nSalvar mesmo assim?`, [
        { text: 'Voltar e ajustar', style: 'cancel' },
        { text: 'Salvar', onPress: doSave },
      ]);
      return;
    }
    doSave();
  }

  function doSave() {
    save.mutate(
      { id: savedId, name, draft },
      {
        onSuccess: (id) => {
          setSavedId(id);
          Alert.alert('Estrutura salva', `"${name.trim()}" está na lista de estruturas do grupo.`);
        },
        onError: (e) => Alert.alert('Não foi possível salvar', e.message),
      },
    );
  }

  function startTournament() {
    const problems = [...checkStructure(levels), ...checkSettings(settings, levelCount)];
    if (kitCheck.blocking) problems.push(kitCheck.blocking);
    const prizeProblem = checkPrizePercents(settings.prizePercents);
    if (prizeProblem) problems.push(prizeProblem);
    if (problems.length) return showProblems(problems);
    setPendingTournament({ groupId, name: name.trim() || 'Torneio', draft });
    router.push({ pathname: '/groups/[groupId]/tournament-start', params: { groupId } });
  }

  const pool = estimatedPool(settings);
  const entries = entryStacks(settings);
  const rebuyTotal = stackTotal(entries.rebuy);

  return (
    <Screen
      footer={
        <>
          <Button title="Escolher jogadores e começar" onPress={startTournament} />
          <Button
            title={savedId ? 'Salvar alterações' : 'Salvar estrutura do grupo'}
            variant="secondary"
            onPress={saveStructure}
            loading={save.isPending}
          />
          <Button title="Voltar e gerar de novo" variant="ghost" onPress={onBack} />
        </>
      }
    >
      <TextField
        label="Nome da estrutura"
        value={name}
        onChangeText={setName}
        placeholder="Torneio de sexta"
        maxLength={60}
      />
      {kitCheck.blocking || kitCheck.warning ? (
        <Card style={kitCheck.blocking ? styles.blockingCard : styles.warningCard}>
          <AppText variant="label" style={kitCheck.blocking ? styles.blocking : styles.warning}>
            {kitCheck.blocking ?? kitCheck.warning}
          </AppText>
        </Card>
      ) : null}
      {initial.warnings
        .filter(
          (w) => w.includes('stack ficou pequeno') || w.includes('chegam ao máximo') || w.includes('Poucas fichas'),
        )
        .map((w) => (
          <Card key={w} style={styles.warningCard}>
            <AppText variant="label" style={styles.warning}>
              {w}
            </AppText>
          </Card>
        ))}

      {/* Stack inicial */}
      <Card>
        <AppText variant="heading">Stack inicial</AppText>
        <AppText variant="number" style={styles.gold}>
          {formatChipValue(settings.startingStack)}
        </AppText>
        {settings.stack.map((chip, i) => (
          <NumberField
            key={`${chip.color}-${chip.value}`}
            label={`${chip.color} (${formatChipValue(chip.value)})`}
            value={chip.count}
            onChange={(count) => setStackCount(i, count)}
          />
        ))}
        <AppText variant="caption">
          As fichas pequenas pagam os primeiros blinds sem troca. Mudar o stack refaz as fichas do rebuy e do add-on.
        </AppText>
      </Card>

      {/* Rebuy e add-on: mesmo valor de sempre, com fichas próprias (o que sobra no kit, de preferência as grandes) */}
      {settings.rebuy.enabled ? (
        <Card>
          <AppText variant="heading">Fichas do rebuy</AppText>
          <AppText variant="number" style={rebuyTotal === settings.startingStack ? styles.gold : styles.blocking}>
            {formatChipValue(rebuyTotal)}
          </AppText>
          {entries.rebuy.map((chip, i) => (
            <NumberField
              key={`rebuy-${chip.color}-${chip.value}-${entriesVersion}`}
              label={`${chip.color} (${formatChipValue(chip.value)})`}
              value={chip.count}
              onChange={(count) => setRebuyCount(i, count)}
            />
          ))}
          <AppText variant="caption">
            O rebuy vale o stack inicial ({formatChipValue(settings.startingStack)}), com fichas que sobram no kit.
          </AppText>
        </Card>
      ) : null}
      {settings.addon.enabled ? (
        <Card>
          <AppText variant="heading">Fichas do add-on</AppText>
          <AppText variant="number" style={styles.gold}>
            {formatChipValue(settings.addon.chips)}
          </AppText>
          {(entries.addon ?? settings.stack.map((c) => ({ ...c, count: 0 }))).map((chip, i) => (
            <NumberField
              key={`addon-${chip.color}-${chip.value}-${entriesVersion}`}
              label={`${chip.color} (${formatChipValue(chip.value)})`}
              value={chip.count}
              onChange={(count) => setAddonCount(i, count)}
            />
          ))}
          <AppText variant="caption">
            Padrão: {ADDON_MULTIPLIER} vezes o stack inicial, quase tudo em fichas grandes (o add-on é no intervalo, com
            os blinds mais altos).
          </AppText>
          <Button title="Refazer fichas do rebuy e do add-on" variant="ghost" compact onPress={remakeEntries} />
        </Card>
      ) : null}

      {/* Entradas e intervalos: resumo do que veio da primeira tela; "Mudar" abre os campos */}
      <Card>
        <View style={styles.row}>
          <AppText variant="heading" style={styles.flex}>
            Entradas e intervalos
          </AppText>
          <Button
            title={editEntries ? 'Fechar' : 'Mudar'}
            variant="ghost"
            compact
            onPress={() => setEditEntries(!editEntries)}
          />
        </View>
        {editEntries ? (
          <>
            <NumberField
              label="Jogadores previstos"
              value={settings.players}
              onChange={(players) => setSettings({ players: players ?? 0 })}
            />
            <MoneyField
              label="Buy-in e rebuy (R$)"
              value={settings.buyinCents}
              onChange={(buyinCents) => setSettings({ buyinCents: buyinCents ?? 0 })}
            />
            <SegmentedControl
              accessibilityLabel="Tem rebuy"
              options={[
                { value: 'yes', label: 'Com rebuy' },
                { value: 'no', label: 'Sem rebuy' },
              ]}
              value={settings.rebuy.enabled ? 'yes' : 'no'}
              onChange={(v) => setSettings({ rebuy: { ...settings.rebuy, enabled: v === 'yes' } })}
            />
            {settings.rebuy.enabled ? (
              <NumberField
                label="Máximo de rebuys por pessoa"
                value={settings.rebuy.maxPerPlayer}
                placeholder="Sem limite"
                onChange={(maxPerPlayer) => setSettings({ rebuy: { ...settings.rebuy, maxPerPlayer } })}
              />
            ) : null}
            <SegmentedControl
              accessibilityLabel="Tem add-on"
              options={[
                { value: 'yes', label: 'Com add-on' },
                { value: 'no', label: 'Sem add-on' },
              ]}
              value={settings.addon.enabled ? 'yes' : 'no'}
              onChange={(v) => setSettings({ addon: { ...settings.addon, enabled: v === 'yes' } })}
            />
            {settings.addon.enabled ? (
              <MoneyField
                label="Valor do add-on (R$)"
                value={settings.addon.cents}
                onChange={(cents) => setSettings({ addon: { ...settings.addon, cents: cents ?? 0 } })}
              />
            ) : null}
            <AppText variant="label">Intervalo a cada</AppText>
            <SegmentedControl
              accessibilityLabel="Intervalo a cada quantas horas"
              options={BREAK_OPTIONS}
              value={toBreakEvery(breaks.everyMinutes)}
              onChange={(v) => setBreaks({ ...breaks, everyMinutes: fromBreakEvery(v) })}
            />
            {breaks.everyMinutes !== null ? (
              <NumberField
                label="Minutos de cada intervalo"
                value={breaks.minutes}
                onChange={(minutes) => setBreaks({ ...breaks, minutes: minutes ?? 0 })}
              />
            ) : null}
            <AppText variant="caption">
              Mudar os intervalos refaz os intervalos da lista de níveis (as trocas de fichas vão junto).
            </AppText>
          </>
        ) : (
          <AppText variant="caption">{entriesSummary(settings, breaks)}</AppText>
        )}
        {settings.rebuy.enabled || settings.addon.enabled ? (
          <NumberField
            label="Rebuy e atrasados até o nível"
            value={settings.rebuy.untilLevel}
            hint="Depois desse nível (e do intervalo do add-on) não entra mais ninguém."
            onChange={(untilLevel) => setSettings({ rebuy: { ...settings.rebuy, untilLevel } })}
          />
        ) : null}
        {settings.addon.enabled ? (
          <AppText variant="caption">
            O intervalo do add-on fica logo depois do nível {settings.rebuy.untilLevel ?? '—'}, mesmo sem outros
            intervalos. Os minutos dele você muda na lista de níveis.
          </AppText>
        ) : null}
      </Card>

      {/* Níveis */}
      <View style={styles.section}>
        <AppText variant="heading">Níveis</AppText>
        <AppText variant="caption">
          {levelCount} níveis, somando {formatHours(Math.round(structureMinutes(levels) / 5) * 5)} com os intervalos. Os
          últimos são de reserva, caso o torneio demore. Toque num nível para editar.
        </AppText>
        <NumberField
          label="Minutos de cada nível"
          value={levelMinutesInput}
          onChange={setLevelMinutesInput}
          hint="Para mudar o tempo de todos os níveis de uma vez."
        />
        {levelMinutesInput !== null && levelMinutesInput !== settings.levelMinutes ? (
          <Button
            title={`Usar ${levelMinutesInput} min em todos os níveis`}
            variant="secondary"
            onPress={confirmLevelMinutes}
          />
        ) : null}
        {levels.map((level, i) =>
          !showAllLevels && i >= LEVELS_PREVIEW ? null : (
            <LevelRow
              key={i}
              level={level}
              number={numbers[i]}
              open={openRow === i}
              onToggle={() => setOpenRow(openRow === i ? null : i)}
              onChange={(next) => setLevels((current) => current.map((l, j) => (j === i ? next : l)))}
              onRemove={() => {
                setLevels((current) => current.filter((_, j) => j !== i));
                setOpenRow(null);
              }}
            />
          ),
        )}
        {levels.length > LEVELS_PREVIEW ? (
          <Button
            title={showAllLevels ? 'Mostrar menos' : `Ver todos (mais ${levels.length - LEVELS_PREVIEW})`}
            variant="ghost"
            onPress={() => {
              setShowAllLevels(!showAllLevels);
              setOpenRow(null);
            }}
          />
        ) : null}
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button title="+ Nível" variant="secondary" onPress={addLevel} />
          </View>
          <View style={styles.flex}>
            <Button title="+ Intervalo" variant="secondary" onPress={addBreak} />
          </View>
        </View>
      </View>

      {/* Premiação */}
      <PrizeCard
        percents={settings.prizePercents}
        pool={pool}
        onChange={(prizePercents) => setSettings({ prizePercents })}
      />

      {/* Contagem de fichas (5c+) */}
      <ChipCountCard
        value={settings.chipCount ?? DEFAULT_CHIP_COUNT}
        onChange={(chipCount) => setSettings({ chipCount })}
      />

      {/* Relógio da jogada */}
      <Card>
        <AppText variant="heading">Relógio da jogada</AppText>
        <SegmentedControl
          accessibilityLabel="Relógio da jogada"
          options={[
            { value: 'yes', label: 'Ligado' },
            { value: 'no', label: 'Desligado' },
          ]}
          value={settings.shotClock.enabled ? 'yes' : 'no'}
          onChange={(v) => setSettings({ shotClock: { ...settings.shotClock, enabled: v === 'yes' } })}
        />
        {settings.shotClock.enabled ? (
          <>
            <NumberField
              label="Segundos antes do flop"
              value={settings.shotClock.preflopSeconds}
              onChange={(n) => setSettings({ shotClock: { ...settings.shotClock, preflopSeconds: n ?? 0 } })}
            />
            <NumberField
              label="Segundos depois do flop"
              value={settings.shotClock.postflopSeconds}
              onChange={(n) => setSettings({ shotClock: { ...settings.shotClock, postflopSeconds: n ?? 0 } })}
            />
            <NumberField
              label="Time banks por jogador"
              value={settings.shotClock.timeBanks}
              onChange={(n) => setSettings({ shotClock: { ...settings.shotClock, timeBanks: n ?? 0 } })}
            />
            <NumberField
              label="Segundos de cada time bank"
              value={settings.shotClock.timeBankSeconds}
              onChange={(n) => setSettings({ shotClock: { ...settings.shotClock, timeBankSeconds: n ?? 0 } })}
            />
            <NumberField
              label="Ligar a partir do nível"
              value={settings.shotClock.fromLevel}
              onChange={(n) => setSettings({ shotClock: { ...settings.shotClock, fromLevel: n ?? 0 } })}
            />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}

function LevelRow({
  level,
  number,
  open,
  onToggle,
  onChange,
  onRemove,
}: {
  level: StructureLevel;
  number: number | null;
  open: boolean;
  onToggle: () => void;
  onChange: (level: StructureLevel) => void;
  onRemove: () => void;
}) {
  const title =
    level.kind === 'level'
      ? `Nível ${number} · ${formatChipValue(level.smallBlind)} / ${formatChipValue(level.bigBlind)}${
          level.ante ? ` · ante ${formatChipValue(level.ante)}` : ''
        }`
      : level.addon
        ? 'Intervalo · add-on'
        : 'Intervalo';

  return (
    <View style={[styles.levelRow, level.kind === 'break' && styles.breakRow]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Editar ${title}`}
        onPress={onToggle}
        style={styles.levelHeader}
      >
        <View style={styles.flex}>
          <AppText variant={level.kind === 'level' ? 'number' : 'label'}>{title}</AppText>
          {level.kind === 'break' && level.colorUp ? <AppText variant="caption">{level.colorUp}</AppText> : null}
        </View>
        <AppText variant="caption">{level.minutes} min</AppText>
      </Pressable>
      {open ? (
        <View style={styles.levelEditor}>
          {level.kind === 'level' ? (
            <>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <NumberField
                    label="Small blind"
                    value={level.smallBlind}
                    onChange={(n) => onChange({ ...level, smallBlind: n ?? 0 })}
                  />
                </View>
                <View style={styles.flex}>
                  <NumberField
                    label="Big blind"
                    value={level.bigBlind}
                    onChange={(n) => onChange({ ...level, bigBlind: n ?? 0 })}
                  />
                </View>
              </View>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <NumberField label="Ante" value={level.ante} onChange={(n) => onChange({ ...level, ante: n ?? 0 })} />
                </View>
                <View style={styles.flex}>
                  <NumberField
                    label="Minutos"
                    value={level.minutes}
                    onChange={(n) => onChange({ ...level, minutes: n ?? 0 })}
                  />
                </View>
              </View>
            </>
          ) : (
            <>
              <NumberField
                label="Minutos"
                value={level.minutes}
                onChange={(n) => onChange({ ...level, minutes: n ?? 0 })}
              />
              <TextField
                label="Troca de fichas (opcional)"
                value={level.colorUp ?? ''}
                onChangeText={(text) => onChange({ ...level, colorUp: text.trim() ? text : null })}
                placeholder="Trocar as fichas Branca (25) por Vermelha (100)"
                maxLength={100}
              />
            </>
          )}
          {level.kind === 'break' && level.addon ? (
            <AppText variant="caption">
              Este é o intervalo do add-on: ele sai sozinho se você escolher “Sem add-on”.
            </AppText>
          ) : (
            <Button title="Remover" variant="danger" compact onPress={onRemove} />
          )}
        </View>
      ) : null}
    </View>
  );
}

/** 210 → "3h30"; 180 → "3h". */
function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** "Sem intervalos": o único intervalo da lista é o do add-on, que anda junto com o fim do rebuy. */
function noRegularBreaks(settings: TournamentSettings): boolean {
  return (settings.breaks ?? DEFAULT_BREAKS).everyMinutes === null;
}

/** Uma linha com o que foi escolhido na primeira tela (jogadores, buy-in, rebuy, add-on e intervalos). */
function entriesSummary(settings: TournamentSettings, breaks: BreakSettings): string {
  const parts = [`${settings.players} jogadores`, `buy-in ${formatBRL(settings.buyinCents)}`];
  if (settings.rebuy.enabled) {
    parts.push(
      settings.rebuy.maxPerPlayer ? `rebuy (até ${settings.rebuy.maxPerPlayer} por pessoa)` : 'rebuy sem limite',
    );
  } else parts.push('sem rebuy');
  parts.push(settings.addon.enabled ? `add-on ${formatBRL(settings.addon.cents)}` : 'sem add-on');
  const every = BREAK_OPTIONS.find((o) => o.value === toBreakEvery(breaks.everyMinutes))?.label;
  parts.push(breaks.everyMinutes === null ? 'sem intervalos' : `intervalo a cada ${every} (${breaks.minutes} min)`);
  return parts.join(' · ');
}

function PrizeCard({ percents, pool, onChange }: { percents: number[]; pool: Cents; onChange: (p: number[]) => void }) {
  return (
    <Card>
      <AppText variant="heading">Premiação</AppText>
      <PrizeEditor
        percents={percents}
        pool={pool}
        onChange={onChange}
        note={`Valores com ${formatBRL(pool)} (só os buy-ins). No torneio, rebuys e add-ons aumentam o prêmio. Dá para mudar a premiação a qualquer momento, inclusive num acordo na mesa final.`}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  flexCenter: { flex: 1, textAlign: 'center' },
  gold: { color: colors.gold },
  warning: { color: colors.warning },
  warningCard: { borderColor: colors.warning },
  blocking: { color: colors.danger },
  blockingCard: { borderColor: colors.danger },
  prizeValue: { minWidth: 110, textAlign: 'right', paddingTop: spacing.lg },
  levelRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  breakRow: { backgroundColor: colors.primarySoft },
  levelHeader: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  levelEditor: { gap: spacing.sm, padding: spacing.lg, paddingTop: 0 },
});
