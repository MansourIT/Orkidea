import type { Bindings } from './env';
import { nowIso, today } from './core/clock';
import { runReminders } from './modules/reminders/reminders.service';

/** Tâche quotidienne : purge des sessions et liens de connexion expirés. */
export async function purgeExpired(env: Bindings): Promise<{ sessions: number; loginTokens: number }> {
  const now = nowIso();
  const [s, t] = await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(now),
  ]);
  return { sessions: s.meta.changes, loginTokens: t.meta.changes };
}

/** Relances : jours ouvrés, matin (heure UTC choisie pour tomber vers 9 h à Paris). */
export const REMINDERS_CRON = '13 8 * * 1-5';

export async function scheduled(controller: ScheduledController, env: Bindings, ctx: ExecutionContext): Promise<void> {
  if (controller.cron === REMINDERS_CRON) {
    ctx.waitUntil(
      runReminders(env, today())
        .then((r) => console.log(r.skipped ? `Relances : ${r.skipped}` : `Relances : ${r.sent.length} envoyée(s), ${r.failed.length} en échec`))
        .catch((err: Error) => console.error(`Relances : ${err.message}`)),
    );
    return;
  }
  ctx.waitUntil(
    purgeExpired(env).then((r) => console.log(`Purge : ${r.sessions} session(s), ${r.loginTokens} lien(s) de connexion supprimés`)),
  );
}
