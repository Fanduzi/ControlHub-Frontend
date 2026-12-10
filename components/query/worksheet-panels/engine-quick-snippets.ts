export type EngineQuickSnippet = {
  id: string;
  labelKey: string;
  statement: string;
};

const ENGINE_QUICK_SNIPPETS: Readonly<Record<string, readonly EngineQuickSnippet[]>> = {
  redis: [
    {
      id: "redis-lrange",
      labelKey: "redis.lrange",
      statement: "LRANGE <key> 0 19",
    },
    {
      id: "redis-hgetall",
      labelKey: "redis.hgetall",
      statement: "HGETALL <key>",
    },
    {
      id: "redis-smembers",
      labelKey: "redis.smembers",
      statement: "SMEMBERS <key>",
    },
    {
      id: "redis-zrange",
      labelKey: "redis.zrange",
      statement: "ZRANGE <key> 0 19 WITHSCORES",
    },
    {
      id: "redis-slowlog",
      labelKey: "redis.slowlog",
      statement: "SLOWLOG GET 10",
    },
  ],
  clickhouse: [
    {
      id: "clickhouse-filter",
      labelKey: "clickhouse.filter",
      statement:
        "SELECT *\nFROM <table>\nWHERE <column> IN ('value_a', 'value_b')\n  AND <column> IS NOT NULL\nLIMIT 50",
    },
    {
      id: "clickhouse-aggregate",
      labelKey: "clickhouse.aggregate",
      statement:
        "SELECT\n  <group_col>,\n  count() AS row_count,\n  sum(<metric_col>) AS total_val,\n  avg(<metric_col>) AS avg_val,\n  min(<metric_col>) AS min_val,\n  max(<metric_col>) AS max_val,\n  uniqExact(<id_col>) AS unique_ids\nFROM <table>\nGROUP BY <group_col>\nLIMIT 50",
    },
  ],
  mongodb: [
    {
      id: "mongodb-aggregate",
      labelKey: "mongodb.aggregate",
      statement:
        'db.<collection>.aggregate([{"$match": {"<field>": {"$eq": "<value>"}}}, {"$group": {"_id": "$<group_field>", "count": {"$sum": 1}}}, {"$limit": 10}])',
    },
  ],
};

export function getEngineQuickSnippets(engine?: string): readonly EngineQuickSnippet[] {
  if (!engine) return [];
  return ENGINE_QUICK_SNIPPETS[engine.trim().toLowerCase()] ?? [];
}
