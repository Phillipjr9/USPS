import { query } from "./_db.js";

/** Mutation + audit insert are a single atomic PostgreSQL statement.
 * A logging failure rolls back the mutation; no-op mutations write no event.
 * The caller's RETURNING must include tracking. Never log credentials here.
 */
export function auditedMutation<T>(
  mutation: string,
  params: unknown[],
  actor: string,
  action: string,
  detailsSql = "'{}'::jsonb"
): Promise<T[]> {
  const actorIndex = params.length + 1;
  const actionIndex = params.length + 2;
  return query<T>(
    `with changed as (${mutation}), logged as (
      insert into admin_activity (actor, action, tracking, details)
      select $${actorIndex}, $${actionIndex}, tracking, ${detailsSql} from changed
      returning id
    ) select * from changed`,
    [...params, actor, action]
  );
}
