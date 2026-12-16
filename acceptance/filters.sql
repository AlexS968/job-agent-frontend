-- Test-only extension of the two C1 observations. Insert after the real
-- decision replay so the original context and the two-row paging test stand.
BEGIN;
INSERT INTO vacancies(id,employer_id,source_namespace,listing_id,title,location,content_digest)
OVERRIDING SYSTEM VALUE VALUES
 (88004,88001,'greenhouse:fixture','ui5-4','Java board','Berlin, Germany (Remote)',repeat('a',64)),
 (88005,88001,'lever:fixture','ui5-5','Java archive','Vienna, Austria (Hybrid)',repeat('b',64));
INSERT INTO source_items(id,source_namespace,source_item_id,listing_namespace,listing_id,
 original_url,fetched_at,created_at,raw_payload,input_version,normalization_version,input_digest,content_digest)
OVERRIDING SYSTEM VALUE
SELECT id,source_namespace,listing_id,source_namespace,listing_id,'https://example.test/'||id,now(),
 (SELECT started_at FROM telegram_intake_boundary) +
 CASE WHEN id=88005 THEN interval '-1 minute' ELSE interval '1 second' END,
 '{}',CASE WHEN id=88004 THEN 'greenhouse-board-v1' ELSE 'lever-postings-v1' END,'v1',content_digest,content_digest
FROM vacancies WHERE id IN (88004,88005);
INSERT INTO vacancy_sources(vacancy_id,source_item_id) VALUES (88004,88004),(88005,88005);
INSERT INTO source_observation_facts(source_item_id,observed_at,facts)
SELECT id,now(),jsonb_build_object('version','vacancy-dates-v1',
 'publication',jsonb_build_object('kind','DATE_ONLY','precision','SOURCE_REPORTED',
 'value',day,'day',day,'field','synthetic-publication','wording',day),
 'availability',jsonb_build_object('status',availability,'basis','SYNTHETIC_EXPLICIT_STATUS',
 'checkedAt','2026-11-29T12:00:00Z'))
FROM (VALUES (88001,'2026-11-25','CLOSED'),(88002,'2026-11-26','OPEN'),
 (88004,'2026-11-27','OPEN'),(88005,'2026-11-24','CLOSED')) t(id,day,availability);
COMMIT;
