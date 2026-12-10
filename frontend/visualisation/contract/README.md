# The API contract

This folder is the agreement between the NestJS API (over Neo4j, through Neogma) and the page (OA-4's DADR ring). The page reads everything it shows from seven `GET` routes under `/api/v1`. If the API answers as described here, the page works on it with no changes.

| File                         | What it is                                                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [openapi.json](openapi.json) | The reference, in OpenAPI 3.0.3. If anything else disagrees with it, it wins. It opens in Swagger UI or Postman.                                                                                                 |
| [dto.ts](dto.ts)             | The same answers as TypeScript interfaces. Use them as controller return types, or `implements` them in your DTO classes.                                                                                        |
| `fixtures/`                  | The exact answer each route should give for the bundled sample, one file per route: `npm run fixtures` writes them, and git leaves them out. Use them as seed data, or as the expected output of your own tests. |
| [CSV.md](CSV.md)             | The CSV files the organisation's data arrives in, and a reference graph model to load them into Neo4j.                                                                                                           |

The page only reads. It sends no `POST`, `PUT` or `DELETE`, and no Cypher ever comes from the browser. The frames analysts build are kept in their own browser, not sent to the API.

## The routes

| Route                      | Answers           | What the page does with it                                                                           |
| -------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /api/v1/organisation` | `OrganisationDto` | Shows the name in the header, names the detail levels, and picks the pair of people Trace opens with |
| `GET /api/v1/channels`     | `ChannelDto[]`    | Builds the legend. Each channel's colour follows its `order`                                         |
| `GET /api/v1/entities`     | `EntityDto[]`     | Lays the org chart round the ring. Every entity is included, the top one too (with `parentId: null`) |
| `GET /api/v1/people`       | `PersonDto[]`     | Places everyone in a unit or HQ (`unitId`)                                                           |
| `GET /api/v1/comms`        | `CommsLinkDto[]`  | Finds routes over the traffic on record: messages per pair of people, per channel                    |
| `GET /api/v1/frames`       | `FrameDto[]`      | Offers example DADR frames as starting points. This route may answer `[]`                            |
| `GET /api/v1/health`       | `HealthDto`       | Called only when loading fails, to tell the analyst whether the API or Neo4j is down                 |

The page calls the six data routes at once when it opens. For the bundled sample that is 95 entities, 88 people and 236 traffic rows: 40 kB of JSON, or 7 kB gzipped. The full-size sample it was cut from (220 entities, 972 people and 3,551 traffic rows) came to 360 kB, or 37 kB gzipped.

## Rules the types cannot express

1. **Ids are domain ids**, such as `"ch-ei-hq"` or `"p0022"`. Keep them as a node property with a uniqueness constraint, and never send Neo4j's `elementId()`. They must not change between calls or restarts, because the example frames, and the frames analysts keep in their browsers, refer to them.
2. **Numbers are plain JSON numbers.** The driver returns Cypher integers as `Integer` objects (`{ low, high }`). Convert them before they leave the API: call `.toNumber()` on each, or set the driver's `disableLosslessIntegers: true` option. This is the slip most likely to happen, because `order` and `count` are integers in the graph.
3. **Send plain objects, not Neogma instances or driver records.** Map query results to the DTOs in the service.
4. **Send plain arrays with every row**, with no envelope (`{ data: [...] }`) and no paging. The page needs the whole graph at once, because it finds routes in the browser.
5. **Row order doesn't matter, but the `order` fields do.** Send rows in any order: the page sorts them. `order` must be set on channels, where it is the position in the legend (so colours stay put), and on entities, where it is the position among siblings (so the ring keeps its layout). Use integers from 0, unique among siblings.
6. **Optional fields** may be left out or sent as `null`. `channelIds` is required: send `[]` when an entity has none. Nothing is inherited from parents.
7. **Traffic has no direction.** A→B and B→A are the same link, and rows for the same pair and channel are added up. A traffic end may be an entity id, when the traffic is on record only for a whole unit.
8. **Errors use NestJS's default body**, `{ statusCode, message, error }`, which any `HttpException` gives. The page shows `message` to the analyst, so keep it short and human: no Cypher, no stack traces, no connection details.
9. **When Neo4j is down**, answer `503` on the data routes (`ServiceUnavailableException`), and `503` on `/health` with `{ "status": "error", "database": "down" }`. A `@nestjs/terminus` health check works too: the page reads its indicator named `neo4j`, `database` or `db`.
10. **The tree may be any depth.** Each entity's `parentId` is its one parent, and that is all the page needs. Its Detail levels follow the depth of the data, so never fix the number of levels in a query or a DTO. The top-level groups the filter switches on and off are the top entity's children of the types `organisation.groupTypes` lists (case ignored; `service` and `group` when it lists none), or the top entities themselves when there are several. `type` is free text: send it as the data has it, and pass `groupTypes` through as it is.
11. **`organisation.levels` names the Detail levels in order**, starting from the level below the top-level groups (or below the top). An entry with an empty name keeps its place, and the page names that level after its formations, so the names after it stay on their own levels. A name for a level the data does not have is not used. `null`, or no levels at all, lets the page name every level after its formations ("Brigades"), or "Level 2" when no one kind makes up half of them.

## The NestJS setup the page expects

```ts
// main.ts
app.setGlobalPrefix('api')
app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' }) // routes become /api/v1/…
```

- Give each route its own controller, for example `@Controller('entities')` with a `@Get()` handler that returns `Promise<EntityDto[]>`.
- CORS is not needed while the page and the API share an origin: the dev server's proxy, NestJS serving the page, or nginx in front of both (the page's Docker image). Only if the page is served from another origin, call `app.enableCors({ origin: '<the page's origin>' })`, with `credentials: true` if analysts sign in by cookie, and put the API's full URL in the page's `config.js`.
- Gzip pays off: it cuts the answers from 360 kB to about 37 kB. The page's Docker image gzips them on the way through. An API reached directly needs the `compression` middleware.
- Authentication is not part of this contract: the API's Auth guard decides who reads. The page sends a session cookie on its own origin as it is, and a bearer token as `Authorization: Bearer …` when its `config.js` gives one (`authToken`). It tells the analyst to sign in on a 401, and that their account has no access on a 403.

## Reading the graph

The contract fixes the JSON, not the graph. [CSV.md](CSV.md) gives the files the organisation's data arrives in, and a reference graph model to load them into. [mock-api/neo4j.ts](../mock-api/neo4j.ts) reads that model with one query per route, in a read transaction. The NestJS API can read the same graph with the same queries, or load its own model in its place.

Fetch each list in one query, never one query per row (N+1). For example, `GET /entities`, with each entity's channels in their order:

```cypher
MATCH (e:Entity)
RETURN e.id AS id, e.name AS name, e.shortName AS shortName, e.type AS type,
       [(e)-[:PART_OF]->(p:Entity) | p.id][0] AS parentId, e.order AS order,
       [(e)-[s:SET_UP_FOR]->(c:Channel) | { at: s.position, id: c.id }] AS channels
```

Sort `channels` by `at` and keep the ids as `channelIds`. `order` comes back as a Neo4j Integer unless the driver is told otherwise, so convert it (rule 2). The query follows a single `PART_OF` from each entity, so it works at any depth (rule 10).

## Checking an API against the contract

From the visualisation's folder (`frontend/visualisation/`), after `npm install` (Node 20.19 or later):

```
npm run check:contract -- http://localhost:8080/api/v1
```

The checker:

- calls every route, and checks each answer against `openapi.json`, naming Neo4j Integers, envelopes, missing fields and wrong types;
- checks that ids are unique and that every reference leads somewhere;
- runs the page's own adapter and model over the answers.

It exits with 1 if anything is wrong, so it can run in CI. It also tells an API that turns it away (401, 403) from an address where no API answers, such as another program on the port.

| Add                                    | When                                                                                                                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--sample`                             | Neo4j holds the sample data. The checker then also compares every row with the sample, and checks that the page reaches the same verdicts, findings and routes on the example frames as it does on the bundled data |
| `--token=<token>`                      | The Auth guard wants a bearer token (`OA_API_TOKEN` works too)                                                                                                                                                      |
| `--header="Cookie: <session cookie>"`  | Any other header the API needs, such as a session cookie. May be repeated                                                                                                                                           |
| `--origin=<page origin>`               | The page is served from another origin: checks the API's CORS answers, and the preflight a token brings. Add `--credentials` if the page sends cookies                                                              |
| `--data=<folder>`, in place of the URL | Checks a folder of the organisation's CSV files ([CSV.md](CSV.md)) instead of an API: the answers the page would get once they are loaded. `npm run check:data <folder>` is the short form                          |

Write option values after `=`, as above. Windows PowerShell drops the bare `--` before npm sees it, so npm keeps the options for itself. The checker reads them back from npm, but a value written after a space comes apart from its option. `npm run check:mock` runs the checker against the mock API, as a self-test.

To see the page on your API, run `npm run dev`. It serves the page at http://127.0.0.1:5173 and passes `/api` to `BACKEND_URL` (http://localhost:8080 when it is not set). If the page had to put anything right in the answers, the header shows "data warnings": click it to list them.

## Changing the contract

Change `openapi.json` first. Then update `dto.ts`, the page's adapter (`src/data/adapter.ts`) and the mock (`mock-api/sample-to-dto.ts`), write the fixtures again (`npm run fixtures`), and run `npm test`. You can add a field the page doesn't read at any time: the page ignores extra fields.
