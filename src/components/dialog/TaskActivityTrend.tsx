export interface TaskActivityDay {
  key: string;
  label: string;
  created: number;
  completed: number;
}

export function TaskActivityTrend({
  title,
  days,
}: {
  title: string;
  days: TaskActivityDay[];
}) {
  const peak = Math.max(
    0,
    ...days.map((day) => Math.max(day.created, day.completed)),
  );
  const scale = Math.max(1, peak);

  return (
    <section className="activity-trend" aria-label={title}>
      <div className="activity-trend-heading">
        <h3>{title}</h3>
        <div className="activity-trend-legend" aria-hidden="true">
          <span>
            <i className="activity-trend-created" />
            新增
          </span>
          <span>
            <i className="activity-trend-completed" />
            完成
          </span>
        </div>
      </div>
      <div className="activity-trend-chart">
        <div className="activity-trend-scale" aria-hidden="true">
          <span>{peak || ""}</span>
          <span>0</span>
        </div>
        <div className="activity-trend-plot">
          <ol className="activity-trend-days" aria-label="逐日新增与完成">
            {days.map((day) => {
              const counts = `新增 ${day.created} 项，完成 ${day.completed} 项`;
              return (
                <li key={day.key} title={counts}>
                  <div className="activity-trend-bars" aria-hidden="true">
                    <span
                      className="activity-trend-created"
                      style={{ height: `${(day.created / scale) * 100}%` }}
                    />
                    <span
                      className="activity-trend-completed"
                      style={{ height: `${(day.completed / scale) * 100}%` }}
                    />
                  </div>
                  <time
                    dateTime={day.key}
                    aria-current={day.label === "今天" ? "date" : undefined}
                  >
                    {day.label}
                  </time>
                  <span className="activity-trend-values" aria-hidden="true">
                    {(day.created > 0 || day.completed > 0) &&
                      `${day.created} / ${day.completed}`}
                  </span>
                  <span className="visually-hidden">{counts}</span>
                </li>
              );
            })}
          </ol>
          {peak === 0 && (
            <p className="activity-trend-empty">暂无新增或完成</p>
          )}
        </div>
      </div>
    </section>
  );
}
