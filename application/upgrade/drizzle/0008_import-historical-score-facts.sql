-- Preserve the prior release's successful-stage count without retaining its runtime reader.
-- The original context and score IDs remain intact. Missing history keeps its prior points-based fallback.
WITH historical AS (
  SELECT id, points, CASE
    WHEN jsonb_typeof(context -> 'stageHistory') = 'array' THEN context -> 'stageHistory'
    ELSE '[]'::jsonb
  END AS stages
  FROM scores WHERE round_execution_id IS NULL AND scoring_facts IS NULL
)
UPDATE scores AS score SET scoring_facts = jsonb_build_object(
  'version', 0,
  'correctStages', CASE WHEN jsonb_array_length(historical.stages) = 0
    THEN CASE WHEN historical.points > 0 THEN 1 ELSE 0 END
    ELSE (SELECT count(*)::integer FROM jsonb_array_elements(historical.stages) AS stage
      WHERE CASE WHEN jsonb_typeof(stage -> 'earnedPoints') = 'number'
        THEN (stage ->> 'earnedPoints')::numeric > 0 AND mod((stage ->> 'earnedPoints')::numeric, 1) = 0
        ELSE false END)
    END
) FROM historical WHERE score.id = historical.id;
