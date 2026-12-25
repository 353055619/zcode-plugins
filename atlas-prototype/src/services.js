export function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export const storageKey = "atlas.catalog.v1";
export function initialCatalog() {
  const samples = [
    [
      "课程服务",
      "course-service",
      [0, 1, 9],
      [
        ["GET", "/courses/{id}", 14382, [0, 1, 9]],
        ["PUT", "/courses/{id}", 982, [0]],
        ["POST", "/courses/publish", 318, [1]],
        ["GET", "/courses", 29508, [9]],
      ],
    ],
    [
      "教学资源服务",
      "asset-service",
      [0, 2],
      [
        ["POST", "/assets", 807, [0, 2]],
        ["GET", "/assets/{id}", 12560, [2]],
      ],
    ],
    [
      "审批服务",
      "approval-service",
      [1, 3],
      [
        ["POST", "/reviews", 318, [1]],
        ["GET", "/reviews", 870, [3]],
        ["PATCH", "/reviews/{id}", 309, [3]],
      ],
    ],
    [
      "教务服务",
      "academic-service",
      [4, 5],
      [
        ["GET", "/classes", 6250, [4, 5]],
        ["POST", "/schedules", 578, [4]],
        ["GET", "/classes/{id}/members", 391, [5]],
      ],
    ],
    [
      "消息服务",
      "message-service",
      [6, 3, 10],
      [
        ["POST", "/messages/send", 12560, [3, 6, 10]],
        ["GET", "/messages", 26849, [6]],
        ["GET", "/messages/{id}/status", 4230, [6, 3]],
      ],
    ],
    [
      "用户服务",
      "identity-service",
      [6, 7, 8],
      [
        ["GET", "/users/{id}", 9462, [6, 7, 8]],
        ["POST", "/users", 526, [7]],
        ["PATCH", "/users/{id}/roles", 378, [8]],
      ],
    ],
    [
      "学习服务",
      "learning-service",
      [10, 11],
      [
        ["POST", "/enrollments", 6740, [10]],
        ["GET", "/progress", 18945, [11]],
        ["PUT", "/progress", 8924, [11]],
      ],
    ],
  ];
  return samples.map(([name, code, links, endpoints], i) => ({
    id: "s" + i,
    name,
    code,
    links,
    apis: endpoints.map(([method, path, count, refs], k) => ({
      id: "a" + i + "-" + k,
      method,
      path,
      refs,
      days: Object.fromEntries(
        Array.from({ length: 7 }, (_, d) => [
          localDay(-d),
          {
            count: Math.round(
              count * (d ? 0.81 + ((i + k + d * 5) % 9) * 0.04 : 1),
            ),
            sample: true,
          },
        ]),
      ),
    })),
  }));
}
export const linked = (db, id) => db.filter((s) => s.links.includes(id));
export const endpoints = (db, id) =>
  linked(db, id).flatMap((s) => s.apis.filter((a) => a.refs.includes(id)));
export function stats(apis, date) {
  const records = apis.map((a) => a.days[date]).filter(Boolean);
  const total = records.reduce((sum, r) => sum + r.count, 0);
  return {
    total: records.length ? total.toLocaleString("en-US") : "—",
    covered: records.length,
    sample: records.some((r) => r.sample),
  };
}
