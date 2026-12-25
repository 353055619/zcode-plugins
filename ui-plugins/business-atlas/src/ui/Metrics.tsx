import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { formatCount, localDay } from "../shared/dates.ts";
import { rollup, type Stats } from "../shared/selectors.ts";
import type { AtlasState, Id } from "../shared/types.ts";

interface Props {
  state: AtlasState;
  /** 模块 ID 列表；多于一个时按接口 ID 去重汇总。 */
  moduleIds: Id[];
  date: string;
  today: string;
  onOpen: () => void;
}

export function dateLabel(date: string, today: string): string {
  if (date === today) return "今日请求";
  if (date === localDay(-1)) return "昨日请求";
  const [, m, d] = date.split("-").map(Number);
  return `${m}月${d}日请求`;
}

export function statsLabel(stats: Stats): string {
  if (!stats.covered) return "尚无已关联接口";
  if (!stats.recorded) return "当天没有请求量记录";
  return `已记录 ${stats.recorded}/${stats.covered} 个接口`;
}

/** 服务数、接口数、请求量。只统计当天有记录的不同接口，共享接口只算一次。 */
export function Metrics({ state, moduleIds, date, today, onOpen }: Props) {
  const { services, endpoints, stats } = useMemo(() => rollup(state, moduleIds, date), [state, moduleIds, date]);
  return (
    <button className="metrics" onClick={onOpen} title="查看微服务与接口明细">
      <span>
        微服务<b>{services.length}</b>
      </span>
      <span>
        关联接口<b>{endpoints.length}</b>
      </span>
      <span>
        {dateLabel(date, today)}
        {stats.sample ? " · 示例" : ""}
        <b>{formatCount(stats.total)}</b>
      </span>
      <ChevronRight size={17} />
    </button>
  );
}
