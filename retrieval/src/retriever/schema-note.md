# Graph notes

## Source layer (original emails, always present)

- `(:EmailAddress)-[:SENT]->(:Message)-[:TO]->(:EmailAddress)`
- `(:Message)-[:IN_THREAD]->(:Thread)`
- `(:Message)-[:REPLY_TO]->(:Message)`: the reply points to the earlier message.
- `Message.id` looks like `MSG-061`, `Thread.id` like `THR-043`. `Message.sentAt` is a datetime, `Message.body` the full text, `Thread.subject` the subject line.
- An email address is not a person or an employer. Some organizations appear only in address domains (e.g. `ellis@buyfon.example`, never named in a body): to find correspondence with such an organization, match `EmailAddress.address CONTAINS 'buyfon'` through `SENT`/`TO`. That shows who exchanged emails, not a reviewed identity.

## Knowledge layer (extracted claims, may be partial or empty)

- `(:Claim)-[:SUBJECT]->(:Entity)`: who or what the claim is about (actor, supplier, project).
- `(:Claim)-[:OBJECT]->(:Entity)`: the claim's target (project, organization, product, booking). Optional for some predicates.
- `(:Claim)-[:CONTEXT]->(:Entity)`: other participants the source names as relevant.
- `(:Claim)-[:SUPPORTED_BY {quotes: [string]}]->(:Message)`: the source messages and exact quotes.
- `(:Entity {kind: 'product'})-[:OF_PLANT]->(:Entity {kind: 'plant'})`: reviewed identity link, not a business fact.
- `Claim` properties: `id`, `predicate`, `value`, `quantity`, `unit`, `period`, `eventDate` (ISO string or null), `assertedAt` (datetime), `modality` (`asserted`, `requested`, `booked`, `reported`, `inferred`), `resolutionIncomplete` (boolean).
- `Entity` properties: `id` (e.g. `person-steph`, `organization-shannel`, `booking-001`), `kind` (`person`, `organization`, `plant`, `product`, `project`, `booking`, `source_actor`), `name`, `aliases` (list). Products have `form` (`seed`, `fresh`, `dried`, `other`, `unknown`); plants have `commonName` and `scientificName`; source actors have `sourceMessageId`.

## Rules

- A claim is what one source asserted, not a verified fact. Always reach the evidence through `SUPPORTED_BY` and return those message IDs.
- Seed and fresh products of the same plant are different entities. To cover a plant, match its products through `OF_PLANT`.
- Count complaints (and other incidents) by distinct thread, `count(DISTINCT t)` over `(:Message)-[:IN_THREAD]->(t:Thread)`, never by claim count.
- A `source_actor` is the unnamed author of one message only (`sourceMessageId`). Never treat two source actors as the same customer and never merge one with a named person; do not use them for distinct-customer counts.
- Requested, booked and reported are different: `PICKUP_REQUESTED`, `PICKUP_ACCEPTED` and `PICKUP_OCCURRED` are separate claims, and `PICKUP_OCCURRED` does not mean the goods were collected. `DELIVERY_PROMISED` is not proof of arrival.
- Many messages have no claims. When the question names something that is not in the entity catalog, match message text instead, e.g. `toLower(m.body) CONTAINS toLower($term)`.
- Unknown dates and scientific names stay null; do not filter them as if they were known.
