import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { RunnerAction } from './api';
import {
  createWorkspace,
  fetchDiff,
  listWorkspaces,
  mergeWorkspace,
  removeWorkspace,
  shipWorkspace,
  suggestText,
} from './changes';
import {
  cancelChat,
  chatPatch,
  chatTranscript,
  createChat,
  listChats,
  removeChat,
  renameChat,
  sendChat,
} from './chat';
import { qk, upsertGoal, useData } from './data';
import {
  applyOrchestratorRun,
  cancelOrchestratorRun,
  fetchOrchestratorAgents,
  getOrchestratorRun,
  getOrchestratorTranscript,
  listOrchestratorRuns,
  startOrchestratorRun,
} from './orchestrator';
import { useSettings } from './settings';
import type {
  Account,
  AccountCreate,
  AccountPatch,
  ChangesSuggestion,
  Goal,
  GoalStart,
  OrchestratorAccess,
  OrchestratorAgent,
  RoutesUpdate,
  RunnerStatus,
  ShipInput,
  StartRunInput,
  TaskCreate,
  TaskNode,
  TaskPatch,
  TasksResponse,
} from './types';

/** TanStack Query hooks over the active DaveClient. Events keep most of these fresh. */

export function useHealth() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'health'),
    queryFn: () => client.health(),
    refetchInterval: 30_000,
  });
}

export function useAccounts() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'accounts'),
    queryFn: () => client.listAccounts(),
    refetchInterval: 60_000,
  });
}

export function useUsage() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'usage'),
    queryFn: () => client.usage(),
    refetchInterval: 30_000,
  });
}

export function useBudget() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'budget'),
    queryFn: () => client.budget(),
    refetchInterval: 30_000,
  });
}

/** Connection state of one account. `poll` re-checks every 3 s while a login is in progress. */
export function useConnection(id: string, poll = false) {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'connection', id),
    queryFn: () => client.connection(id),
    refetchInterval: poll ? 3_000 : false,
    staleTime: 15_000,
  });
}

export function useConnect() {
  const { client, sourceKey } = useData();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.connect(id),
    onSuccess: (result, id) => qc.setQueryData(qk(sourceKey, 'connection', id), result.connection),
  });
}

export function useTimeseries(minutes = 60, bucketSec = 60) {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'timeseries', minutes, bucketSec),
    queryFn: () => client.timeseries(minutes, bucketSec),
    refetchInterval: 60_000,
  });
}

export function useRoutes() {
  const { client, sourceKey } = useData();
  return useQuery({ queryKey: qk(sourceKey, 'routes'), queryFn: () => client.routes() });
}

export function useModels() {
  const { client, sourceKey } = useData();
  return useQuery({ queryKey: qk(sourceKey, 'models'), queryFn: () => client.models() });
}

export function useTasks() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'tasks'),
    queryFn: () => client.tasks(),
    refetchInterval: 60_000,
  });
}

export function useBrain() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'brain'),
    queryFn: () => client.brain(),
    refetchInterval: 60_000,
  });
}

export function useRunner() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'runner'),
    queryFn: () => client.runner(),
    refetchInterval: 15_000,
    retry: (count, err) => (err as { status?: number }).status !== 501 && count < 2,
  });
}

function useAccountsCache() {
  const { sourceKey } = useData();
  const qc = useQueryClient();
  const key = qk(sourceKey, 'accounts');
  return {
    upsert: (account: Account) =>
      qc.setQueryData<Account[]>(key, (prev) => {
        if (!prev) return [account];
        const i = prev.findIndex((a) => a.id === account.id);
        if (i === -1) return [...prev, account];
        const next = prev.slice();
        next[i] = account;
        return next;
      }),
    remove: (id: string) =>
      qc.setQueryData<Account[]>(key, (prev) => prev?.filter((a) => a.id !== id)),
    invalidate: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: qk(sourceKey, 'usage') });
      qc.invalidateQueries({ queryKey: qk(sourceKey, 'budget') });
    },
  };
}

export function useCreateAccount() {
  const { client } = useData();
  const cache = useAccountsCache();
  return useMutation({
    mutationFn: (body: AccountCreate) => client.createAccount(body),
    onSuccess: (account) => cache.upsert(account),
    onSettled: () => cache.invalidate(),
  });
}

export function useUpdateAccount() {
  const { client, sourceKey } = useData();
  const qc = useQueryClient();
  const cache = useAccountsCache();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: AccountPatch }) =>
      client.updateAccount(id, patch),
    // Optimistic toggle so the switch responds instantly; rolled back on error.
    onMutate: async ({ id, patch }) => {
      const key = qk(sourceKey, 'accounts');
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Account[]>(key);
      if (prev && patch.enabled !== undefined) {
        qc.setQueryData<Account[]>(
          key,
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  enabled: patch.enabled as boolean,
                  status: patch.enabled ? 'active' : 'disabled',
                }
              : a,
          ),
        );
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk(sourceKey, 'accounts'), ctx.prev);
    },
    onSuccess: (account) => cache.upsert(account),
    onSettled: () => qc.invalidateQueries({ queryKey: qk(sourceKey, 'budget') }),
  });
}

export function useDeleteAccount() {
  const { client } = useData();
  const cache = useAccountsCache();
  return useMutation({
    mutationFn: (id: string) => client.deleteAccount(id),
    onSuccess: (_r, id) => cache.remove(id),
    onSettled: () => cache.invalidate(),
  });
}

/** Patches the cached task list so the graph reflects a write before its event arrives. */
function useTasksCache() {
  const { sourceKey } = useData();
  const qc = useQueryClient();
  const key = qk(sourceKey, 'tasks');
  return {
    upsert: (task: TaskNode) =>
      qc.setQueryData<TasksResponse>(key, (prev) => {
        if (!prev) return prev;
        const tasks = prev.graph.tasks.slice();
        const i = tasks.findIndex((t) => t.id === task.id);
        if (i === -1) tasks.push(task);
        else tasks[i] = task;
        return { ...prev, graph: { ...prev.graph, tasks } };
      }),
    remove: (id: string) =>
      qc.setQueryData<TasksResponse>(key, (prev) =>
        prev
          ? {
              ...prev,
              graph: { ...prev.graph, tasks: prev.graph.tasks.filter((t) => t.id !== id) },
            }
          : prev,
      ),
    invalidate: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: qk(sourceKey, 'brain') });
    },
  };
}

export function useCreateTask() {
  const { client } = useData();
  const cache = useTasksCache();
  return useMutation({
    mutationFn: (body: TaskCreate) => client.createTask(body),
    onSuccess: (task) => cache.upsert(task),
    onSettled: () => cache.invalidate(),
  });
}

export function useUpdateTask() {
  const { client } = useData();
  const cache = useTasksCache();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) => client.updateTask(id, patch),
    onSuccess: (task) => cache.upsert(task),
    onSettled: () => cache.invalidate(),
  });
}

export function useDeleteTask() {
  const { client } = useData();
  const cache = useTasksCache();
  return useMutation({
    mutationFn: (id: string) => client.deleteTask(id),
    onSuccess: (_r, id) => cache.remove(id),
    onSettled: () => cache.invalidate(),
  });
}

export function useUpdateRoutes() {
  const { client, sourceKey } = useData();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RoutesUpdate) => client.updateRoutes(body),
    onSuccess: ({ defaultRoute, routes }) => {
      qc.setQueryData(qk(sourceKey, 'routes'), { defaultRoute, routes });
      // The model list exposes one `davecode/<route>` entry per route.
      qc.invalidateQueries({ queryKey: qk(sourceKey, 'models') });
    },
  });
}

export function useRunnerAction() {
  const { client, sourceKey } = useData();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: RunnerAction) => client.runnerAction(action),
    onSuccess: (status: RunnerStatus) => qc.setQueryData(qk(sourceKey, 'runner'), status),
  });
}

export function useGoals() {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'goals'),
    queryFn: () => client.goals(),
    refetchInterval: 60_000,
    retry: (count, err) => (err as { status?: number }).status !== 501 && count < 2,
  });
}

function useGoalsCache() {
  const { sourceKey } = useData();
  const qc = useQueryClient();
  return (goal: Goal) =>
    qc.setQueryData<Goal[]>(qk(sourceKey, 'goals'), (prev) => upsertGoal(prev, goal));
}

export function useStartGoal() {
  const { client } = useData();
  const upsert = useGoalsCache();
  return useMutation({
    mutationFn: (body: GoalStart) => client.startGoal(body),
    onSuccess: (goal) => upsert(goal),
  });
}

export function useExecuteGoal() {
  const { client } = useData();
  const upsert = useGoalsCache();
  return useMutation({
    mutationFn: (id: string) => client.executeGoal(id),
    onSuccess: (goal) => upsert(goal),
  });
}

export function useGoalArtifact(goalId: string | undefined, taskId: string | undefined) {
  const { client, sourceKey } = useData();
  return useQuery({
    queryKey: qk(sourceKey, 'goal-artifact', goalId ?? '', taskId ?? ''),
    queryFn: () => client.goalArtifact(goalId as string, taskId as string),
    enabled: Boolean(goalId && taskId),
    staleTime: 60_000,
  });
}

export function useCancelGoal() {
  const { client } = useData();
  const upsert = useGoalsCache();
  return useMutation({
    mutationFn: (id: string) => client.cancelGoal(id),
    onSuccess: (goal) => upsert(goal),
  });
}

/** Start the runner on one specific task (`POST /api/runner/start { taskId }`). */
export function useRunTask() {
  const { client, sourceKey } = useData();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => client.runnerAction('start', { taskId }),
    onSuccess: (status: RunnerStatus) => qc.setQueryData(qk(sourceKey, 'runner'), status),
  });
}

// --- Pane orchestrator ---------------------------------------------------------------------

function useGateway() {
  const settings = useSettings();
  return { base: settings.gatewayUrl.replace(/\/+$/, ''), token: settings.token };
}

/** Installed agents, or null when this gateway has no orchestrator (the bar then broadcasts). */
export function useOrchestratorAgents() {
  const { sourceKey, connection } = useData();
  const { base, token } = useGateway();
  return useQuery({
    queryKey: qk(sourceKey, 'orchestrator', 'agents'),
    queryFn: () => fetchOrchestratorAgents(base, token),
    enabled: connection.mode === 'live',
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: false,
  });
}

/**
 * Hydrates the orchestrator store from `GET /runs` on mount and whenever the event stream
 * (re)opens, since snapshots sent while it was down are not replayed.
 */
export function useOrchestratorRuns(enabled: boolean, projectId?: string) {
  const { sourceKey, connection, orchestrator } = useData();
  const { base, token } = useGateway();
  const runs = useQuery({
    queryKey: qk(sourceKey, 'orchestrator', 'runs', projectId ?? ''),
    queryFn: () => listOrchestratorRuns(base, token, projectId),
    enabled: enabled && connection.mode === 'live',
    retry: false,
  });
  useEffect(() => {
    if (runs.data) orchestrator.hydrate(runs.data);
  }, [runs.data, orchestrator]);
  const open = connection.stream.state === 'open';
  const { refetch } = runs;
  useEffect(() => {
    if (open && enabled) void refetch();
  }, [open, enabled, refetch]);
  return runs;
}

/**
 * Loads what a run's agents printed before this page was listening (an older run, or one that
 * was already going when the app opened) and puts it under the live output.
 */
export function useOrchestratorTranscript(runId: string | undefined) {
  const { sourceKey, connection, orchestrator } = useData();
  const { base, token } = useGateway();
  const transcript = useQuery({
    queryKey: qk(sourceKey, 'orchestrator', 'transcript', runId ?? ''),
    queryFn: () => getOrchestratorTranscript(base, token, runId ?? ''),
    enabled: Boolean(runId) && connection.mode === 'live',
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  useEffect(() => {
    if (runId && transcript.data) orchestrator.hydrateTranscript(runId, transcript.data);
  }, [runId, transcript.data, orchestrator]);
  // After a dropped stream the missed output is only in the gateway's copy.
  const open = connection.stream.state === 'open';
  const { refetch } = transcript;
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && runId) void refetch();
    wasOpen.current = open;
  }, [open, runId, refetch]);
  return transcript;
}

export function useStartOrchestratorRun() {
  const { orchestrator } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (input: StartRunInput & { projectId?: string }) => {
      const { projectId, ...body } = input;
      return startOrchestratorRun(base, token, body, projectId);
    },
    onSuccess: (run) => orchestrator.upsert(run),
  });
}

export function useCancelOrchestratorRun() {
  const { orchestrator } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: async (id: string) => {
      await cancelOrchestratorRun(base, token, id);
      // The snapshot also arrives as an event; this covers a stream that is down.
      return getOrchestratorRun(base, token, id).catch(() => undefined);
    },
    onSuccess: (run) => {
      if (run) orchestrator.upsert(run);
    },
  });
}

export function useApplyOrchestratorRun() {
  const { orchestrator } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (id: string) => applyOrchestratorRun(base, token, id),
    onSuccess: (run) => orchestrator.upsert(run),
  });
}

// --- Changes review --------------------------------------------------------------------------

/**
 * The project's workspaces (checkout plus isolated panes), polled while `enabled`. `data` is
 * null when this gateway has no changes review.
 */
export function useChangesWorkspaces(enabled: boolean, projectId?: string) {
  const { sourceKey, connection } = useData();
  const { base, token } = useGateway();
  return useQuery({
    queryKey: qk(sourceKey, 'changes', 'workspaces', projectId ?? ''),
    queryFn: () => listWorkspaces(base, token, projectId),
    enabled: enabled && connection.mode === 'live',
    refetchInterval: 4000,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

/** The patch of one workspace (or one of its files), refreshed when its file list changes. */
export function useChangesDiff(
  id: string | undefined,
  file: string | undefined,
  version: string,
  projectId?: string,
) {
  const { sourceKey, connection } = useData();
  const { base, token } = useGateway();
  return useQuery({
    queryKey: qk(sourceKey, 'changes', 'diff', projectId ?? '', id ?? '', file ?? '', version),
    queryFn: () => fetchDiff(base, token, id ?? 'main', file, projectId),
    enabled: id !== undefined && connection.mode === 'live',
    placeholderData: (previous) => previous,
    retry: false,
  });
}

function useChangesMutation<I, O>(run: (base: string, token: string, input: I) => Promise<O>) {
  const { sourceKey } = useData();
  const { base, token } = useGateway();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => run(base, token, input),
    onSettled: () => qc.invalidateQueries({ queryKey: qk(sourceKey, 'changes') }),
  });
}

export const useCreateWorkspace = () =>
  useChangesMutation((base, token, input: string | { label: string; projectId?: string }) =>
    typeof input === 'string'
      ? createWorkspace(base, token, input)
      : createWorkspace(base, token, input.label, input.projectId),
  );

export const useShipWorkspace = () =>
  useChangesMutation((base, token, input: { id: string; ship: ShipInput; projectId?: string }) =>
    shipWorkspace(base, token, input.id, input.ship, input.projectId),
  );

export const useMergeWorkspace = () =>
  useChangesMutation((base, token, input: { id: string; message?: string; projectId?: string }) =>
    mergeWorkspace(base, token, input.id, input.message, input.projectId),
  );

export const useRemoveWorkspace = () =>
  useChangesMutation(
    (base, token, input: { id: string; deleteBranch: boolean; projectId?: string }) =>
      removeWorkspace(base, token, input.id, input.deleteBranch, input.projectId),
  );

/** Suggestions change nothing on disk, so they do not refresh the workspaces. */
export function useSuggestText() {
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (input: { id: string; agent?: ChangesSuggestion['by']; projectId?: string }) =>
      suggestText(base, token, input.id, input.agent, input.projectId),
  });
}

// --- Agent chats -------------------------------------------------------------------------------

/**
 * The project's chats, put into the chat store. `data` is null when this gateway has no chats.
 * Fetched again when the event stream reopens, since snapshots sent meanwhile are not replayed.
 */
export function useChats(enabled: boolean) {
  const { sourceKey, connection, chat } = useData();
  const { base, token } = useGateway();
  const query = useQuery({
    queryKey: qk(sourceKey, 'chat', 'sessions'),
    queryFn: () => listChats(base, token),
    enabled: enabled && connection.mode === 'live',
    retry: false,
  });
  useEffect(() => {
    if (query.data) chat.hydrate(query.data);
  }, [query.data, chat]);
  const open = connection.stream.state === 'open';
  const { refetch } = query;
  useEffect(() => {
    if (open && enabled) void refetch();
  }, [open, enabled, refetch]);
  return query;
}

/** What a chat's agent printed before this page was listening. */
export function useChatTranscript(id: string | undefined) {
  const { sourceKey, connection, chat } = useData();
  const { base, token } = useGateway();
  const query = useQuery({
    queryKey: qk(sourceKey, 'chat', 'transcript', id ?? ''),
    queryFn: () => chatTranscript(base, token, id ?? ''),
    enabled: Boolean(id) && connection.mode === 'live',
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  useEffect(() => {
    if (id && query.data) chat.hydrateTranscript(id, query.data);
  }, [id, query.data, chat]);
  return query;
}

/** The diff of one finished turn, fetched when it is opened. */
export function useChatPatch(id: string, turn: string, enabled: boolean) {
  const { sourceKey, connection } = useData();
  const { base, token } = useGateway();
  return useQuery({
    queryKey: qk(sourceKey, 'chat', 'patch', id, turn),
    queryFn: () => chatPatch(base, token, id, turn),
    enabled: enabled && connection.mode === 'live',
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useCreateChat() {
  const { chat } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (agent: OrchestratorAgent) => createChat(base, token, agent),
    onSuccess: (session) => chat.upsert(session),
  });
}

export function useSendChat() {
  const { chat } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (input: { id: string; text: string; access: OrchestratorAccess }) =>
      sendChat(base, token, input.id, input.text, input.access),
    onSuccess: (session) => chat.upsert(session),
  });
}

export function useRenameChat() {
  const { chat } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (input: { id: string; title: string }) =>
      renameChat(base, token, input.id, input.title),
    onSuccess: (session) => chat.upsert(session),
  });
}

export function useRemoveChat() {
  const { chat } = useData();
  const { base, token } = useGateway();
  return useMutation({
    mutationFn: (id: string) => removeChat(base, token, id),
    onSuccess: (_result, id) => chat.remove(id),
  });
}

export function useCancelChat() {
  const { base, token } = useGateway();
  return useMutation({ mutationFn: (id: string) => cancelChat(base, token, id) });
}
