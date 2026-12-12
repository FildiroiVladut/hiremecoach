import { FIELDS } from "@/data/esco/fields";

/**
 * Work domains on the quiz's first step (the dial): the 12 core fields of
 * src/data/esco/fields.ts, which is the source of truth since round 5 (E0).
 * `short` is printed on the wheel; `name` and `roles` show in its centre.
 * The order is the order around the wheel, clockwise from 12 o'clock.
 */
type CoreField = Extract<(typeof FIELDS)[number], { core: true }>;

export const DOMAINS = FIELDS.filter((f): f is CoreField => f.core).map(({ id, short, name, roles }) => ({ id, short, name, roles }));

export type DomainId = CoreField["id"];

export const DOMAIN_IDS = DOMAINS.map((d) => d.id) as unknown as readonly [DomainId, ...DomainId[]];

export const domainName = (id: string) => FIELDS.find((d) => d.id === id)?.name ?? id;
