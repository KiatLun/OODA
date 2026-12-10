# The organisation as CSV files

The organisation's data arrives as CSV files: one file per kind of row, with the contract's fields as columns. Whoever prepares the data needs only a spreadsheet, and nothing in the code changes from one organisation to the next.

The visualisation's tools read and write this layout. Run them in its folder (`frontend/visualisation/`), after `npm install`:

| Command                               | What it does                                                                                                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:data <folder>`         | Reads a folder of these files as the page will, once they are loaded. It names every reference that leads nowhere, and lists the Detail levels and the filter the page will show. Its exit code is 1 when there is something to fix                           |
| `npm run mock-api -- --data=<folder>` | Serves a folder as the API would, so the page shows that organisation with no database. Run `npm run dev` beside it                                                                                                                                           |
| `npm run csv -- --out=<folder>`       | Writes the bundled sample in this layout: the data to load into the backend's Neo4j for `npm run check:contract -- <url> --sample`. Add `--shape=deep` (or `flat`, `two`, `ragged`, `roots`, `channels`, `typed`) for a made-up organisation of another shape |

How the backend loads the files is its own choice. The [reference graph model](#the-reference-graph-model) at the end is one way to do it: [mock-api/neo4j.ts](../mock-api/neo4j.ts) reads that model with one query per route, so a loader that writes it can reuse those queries as they are.

## The files

- UTF-8. Excel's "CSV UTF-8" works, byte-order mark and all.
- Comma-separated, with one header row.
- A field holding a comma, a quote or a line break goes in double quotes, with any quote inside doubled.
- Columns may come in any order, and columns not listed here are ignored.
- An empty field means "not given".

| File                          | Columns (**required**)                                                     | One row for each                                              |
| ----------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `organisation.csv`            | **name**, note, isSample, defaultTraceFromId, defaultTraceToId, groupTypes | the organisation: one row                                     |
| `levels.csv` (optional)       | **level**, **name**, hint                                                  | Detail level the data names                                   |
| `channels.csv`                | **id**, **name**, description, order                                       | means of communication                                        |
| `entities.csv`                | **id**, **name**, shortName, **type**, **parentId**, order, channelIds     | entity in the org chart: the top, every formation, every unit |
| `people.csv`                  | **id**, **name**, role, **unitId**                                         | person                                                        |
| `comms.csv`                   | **sourceId**, **targetId**, **channelId**, count                           | traffic on record between two ends, on one channel            |
| `frames.csv` (optional)       | **id**, **title**, shortTitle, note, loop                                  | example DADR frame                                            |
| `frame_stages.csv` (optional) | **frameId**, **stage**, position, **refId**                                | person or entity in one of a frame's stages                   |

What the columns mean:

- **Ids** are any text, unique within their file. A person and an entity should not share one. Keep them the same from one load to the next, because frames refer to them.
- **The org chart** is `entities.csv`.
  - `parentId` is the parent's id. Leave it empty for the top, or for each top when the organisation has several. The tree may be as deep as the organisation is, and ragged.
  - `type` is free text ("brigade", "department", "hq"). The top entity's children of the types `groupTypes` names (in `organisation.csv`) become the groups the page's filter switches on and off.
  - `hq` has a meaning of its own: an `hq` entity with nothing under it is its formation's HQ. What is in the formation reports to it, and it reports to the HQ of the formation above. A formation with no HQ of its own reports through the nearest one above. The Structure tab draws these reporting lines.
  - A unit is an entity people belong to. Its `channelIds` lists the channels it is set up for, separated by `;`.
  - `order` is the entity's place among its siblings, from 0. Left empty, the rows' order is used.
- **People** belong to the entity in `unitId`: a unit, or a formation (the page gives a formation an HQ for them).
- **Traffic** has no direction.
  - An end (`sourceId`, `targetId`) is a person, or an entity when the traffic is on record only for the whole unit.
  - `count` is the number of messages, 1 when empty.
  - Rows for the same two ends and channel add up.
- **Levels** name the page's Detail levels, numbered from 1: the level below the top-level groups (or below the top).
  - A level the file leaves out is named after its formations ("Brigades").
  - Without the file, the page names every level that way.
- **The organisation's row**:
  - `isSample` is `true` for made-up data, and the page's header then says so.
  - `defaultTraceFromId` and `defaultTraceToId` are the two people Trace opens with.
  - `groupTypes` names the types of the top-level groups, separated by `;`, such as `command` or `service;agency`. Case is ignored. Empty means `service` and `group`. The page's filter switches these groups on and off, and is named after them ("Commands"). It needs at least two of them. With several top entities (no single top), they are the groups, whatever their type.
- **Frames**: `stage` is 1 to 4 (Detect, Assess, Decide, Respond), and `position` orders a stage's people and entities. `loop` is `true` to draw the loop back.
- `isSample` and `loop` read as true when they say `true`, `yes` or `1`, in any case.

## The reference graph model

```
(:Organisation {name, note, isSample, defaultTraceFromId, defaultTraceToId, groupTypes})
(:Level {level, name, hint})
(:Channel {id, name, description, order})
(:Entity {id, name, shortName, type, order})-[:PART_OF]->(:Entity)            as many levels as the organisation has
(:Entity)-[:SET_UP_FOR {position}]->(:Channel)
(:Person {id, name, role})-[:MEMBER_OF]->(:Entity)
(:Person or :Entity)-[:COMMUNICATED_WITH {channelId, count}]->(:Person or :Entity)
(:Frame {id, title, shortTitle, note, loop, order})-[:INCLUDES {stage, position}]->(:Person or :Entity)
```

Every entity is an `Entity`, at whatever depth, linked to its parent by one `PART_OF`. There is no label or property for each level, so the model holds an organisation of any shape. `Channel.id`, `Entity.id`, `Person.id`, `Frame.id` and `Level.level` are unique, with a constraint each.

From the files to the graph:

| File               | Becomes                                                                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organisation.csv` | One `Organisation`. `isSample` is a boolean. `groupTypes` is a list of strings, the field split on `;`, and is left unset when the field is empty                                                                 |
| `levels.csv`       | One `Level` for each row whose `level` is 1 or more                                                                                                                                                               |
| `channels.csv`     | One `Channel` for each row. `order` follows the rows when the field is empty                                                                                                                                      |
| `entities.csv`     | One `Entity` for each row, `PART_OF` its parent, and `SET_UP_FOR` each channel in `channelIds`, with `position` its place in the list (0, 1, …). `order` follows the rows when the field is empty                 |
| `people.csv`       | One `Person` for each row, `MEMBER_OF` the entity in `unitId`                                                                                                                                                     |
| `comms.csv`        | One `COMMUNICATED_WITH {channelId}` for each pair of ends and channel, from the first end to the second. `count` is the rows' counts added up. An end is the `Person` with that id or, failing that, the `Entity` |
| `frames.csv`       | One `Frame` for each row. `order` is the row's place in the file, and `loop` a boolean                                                                                                                            |
| `frame_stages.csv` | One `INCLUDES {stage, position}` for each row, from the frame to the person or entity in `refId`. `position` follows the rows when the field is empty                                                             |

[mock-api/neo4j.ts](../mock-api/neo4j.ts) reads this model: `READS` holds one Cypher query per route, run in a read transaction, and `toAnswer` turns each query's records into the contract's JSON.
