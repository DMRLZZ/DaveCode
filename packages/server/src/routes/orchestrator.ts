import {
  type Engine,
  OrchestratorError,
  type OrchestratorErrorCode,
  type OrchestratorService,
  startRunSchema,
} from '@davecode/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { sendApiError } from '../errors';

const STATUS: Record<OrchestratorErrorCode, number> = {
  not_found: 404,
  no_agents: 409,
  not_a_repository: 409,
  busy: 409,
  not_appliable: 409,
};

/** Also matches an `OrchestratorError` from another copy of core (bundled hosts). */
function orchestratorError(error: unknown): OrchestratorError | undefined {
  if (error instanceof OrchestratorError) return error;
  if (!(error instanceof Error) || error.name !== 'OrchestratorError') return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' && Object.hasOwn(STATUS, code)
    ? (error as OrchestratorError)
    : undefined;
}

const PROJECT_ID = /^[a-f0-9]{16}$/;

function queryProject(query: unknown): string | undefined | null {
  if (!query || typeof query !== 'object' || !('project' in query)) return undefined;
  const value = (query as { project?: unknown }).project;
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !PROJECT_ID.test(value)) return null;
  return value;
}

/**
 * Pane orchestrator: `/api/orchestrator/*`. Registered only when the host gave the gateway an
 * `OrchestratorService` (or a multi-project resolver); every decision is the service's, these
 * routes only translate HTTP.
 */
export function registerOrchestratorRoutes(
  app: FastifyInstance,
  engine: Engine,
  orchestrator?: OrchestratorService,
  resolveOrchestrator?: (projectId?: string, runId?: string) => OrchestratorService | undefined,
): void {
  if (!orchestrator && !resolveOrchestrator) return;
  const { audit } = engine;

  const pick = (
    reply: FastifyReply,
    query: unknown,
    runId?: string,
  ): OrchestratorService | null => {
    const project = queryProject(query);
    if (project === null) {
      sendApiError(reply, 400, 'invalid_query', '`project` must be a 16-hex project id');
      return null;
    }
    const service = resolveOrchestrator ? resolveOrchestrator(project, runId) : orchestrator;
    if (!service) {
      sendApiError(reply, 404, 'not_found', 'No orchestrator is available for this project.');
      return null;
    }
    return service;
  };

  /** Maps `OrchestratorError` refusals to the `/api` error envelope; anything else is a 500. */
  const guarded = async <T>(
    reply: FastifyReply,
    work: () => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; reply: FastifyReply }> => {
    try {
      return { ok: true, value: await work() };
    } catch (error) {
      const known = orchestratorError(error);
      if (!known) throw error;
      return {
        ok: false,
        reply: sendApiError(reply, STATUS[known.code], known.code, known.message),
      };
    }
  };

  const unknownRun = (reply: FastifyReply, id: string) =>
    sendApiError(reply, 404, 'not_found', `unknown run "${id}"`);

  app.get('/api/orchestrator/agents', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const svc = pick(reply, request.query);
    if (!svc) return reply;
    return { agents: await svc.agents() };
  });

  app.get('/api/orchestrator/runs', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const svc = pick(reply, request.query);
    if (!svc) return reply;
    return { runs: svc.list() };
  });

  app.post('/api/orchestrator/runs', async (request, reply) => {
    const svc = pick(reply, request.query);
    if (!svc) return reply;
    const parsed = startRunSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(reply, 400, 'invalid_body', z.prettifyError(parsed.error));
    }
    const result = await guarded(reply, () => svc.start(parsed.data));
    if (!result.ok) return result.reply;
    audit.record({
      actor: 'api',
      action: 'orchestrator.start',
      target: result.value.id,
      details: { agents: result.value.agents },
    });
    return reply.code(202).send(result.value);
  });

  app.get<{ Params: { id: string } }>('/api/orchestrator/runs/:id', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const svc = pick(reply, request.query, request.params.id);
    if (!svc) return reply;
    const run = svc.get(request.params.id);
    if (!run) return unknownRun(reply, request.params.id);
    return run;
  });

  app.get<{ Params: { id: string } }>(
    '/api/orchestrator/runs/:id/output',
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const svc = pick(reply, request.query, request.params.id);
      if (!svc) return reply;
      const output = svc.transcript(request.params.id);
      if (!output) return unknownRun(reply, request.params.id);
      return { output };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/orchestrator/runs/:id/cancel',
    async (request, reply) => {
      const { id } = request.params;
      const svc = pick(reply, request.query, id);
      if (!svc) return reply;
      if (svc.cancel(id)) {
        audit.record({ actor: 'api', action: 'orchestrator.cancel', target: id });
        return reply.code(204).send();
      }
      const run = svc.get(id);
      if (!run) return unknownRun(reply, id);
      return sendApiError(reply, 409, 'not_active', `run "${id}" is already ${run.status}`);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/orchestrator/runs/:id/apply',
    async (request, reply) => {
      const { id } = request.params;
      const svc = pick(reply, request.query, id);
      if (!svc) return reply;
      const result = await guarded(reply, () => svc.apply(id));
      if (!result.ok) return result.reply;
      audit.record({ actor: 'api', action: 'orchestrator.apply', target: id });
      return result.value;
    },
  );
}
