# CSV import goes through the API, not LOAD CSV

The data-entry client uploads CSV files to NestJS. NestJS parses and validates the rows, then writes them with parameterised Cypher (`UNWIND $rows AS row MERGE ...`) in batches, inside one transaction. We don't use Neo4j's `LOAD CSV`, because it can only read files from the database server's own import folder or a URL. Uploaded files arrive at NestJS, and in production Neo4j may run on a different host.

## Considered options

- **Save uploads into a folder shared with Neo4j's import directory and run `LOAD CSV`**: rejected. It ties the API and the database to a shared filesystem, and rows can only be checked after they reach the database.

## Consequences

- Bad rows can be rejected before anything is written, and a failed import leaves the graph unchanged.
- Relationship types come from the uploaded file. Neo4j 5.26+ can set them dynamically with `$(row.relationshipType)`, but the importer still only accepts types from an allowlist, so a typo can't create a new relationship type in the graph.
- Version-controlled `LOAD CSV` scripts may still be used to seed a local database by hand.
