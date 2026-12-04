// Dünne, synchrone Hülle um sql.js. Die Domänenmodule aus src/ erwarten die
// node:sqlite-Schnittstelle (.prepare/.get/.all/.run/.iterate/.exec).
export function createDbAdapter(SQL, bytes = null) {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();

  const rows = (statement) => {
    const out = [];
    while (statement.step()) out.push(statement.getAsObject());
    return out;
  };

  const bind = (statement, params) => {
    statement.bind(params.length ? params : []);
  };

  const prepared = (sql) => ({
    get(...params) {
      const statement = db.prepare(sql);
      try {
        bind(statement, params);
        return statement.step() ? statement.getAsObject() : undefined;
      } finally {
        statement.free();
      }
    },
    all(...params) {
      const statement = db.prepare(sql);
      try {
        bind(statement, params);
        return rows(statement);
      } finally {
        statement.free();
      }
    },
    iterate(...params) {
      const statement = db.prepare(sql);
      bind(statement, params);
      return {
        *[Symbol.iterator]() {
          try {
            while (statement.step()) yield statement.getAsObject();
          } finally {
            statement.free();
          }
        },
      };
    },
    run(...params) {
      const statement = db.prepare(sql);
      try {
        bind(statement, params);
        statement.step();
      } finally {
        statement.free();
      }
      const info = db.exec('SELECT last_insert_rowid() AS id, changes() AS changes')[0]?.values?.[0] ?? [];
      return { lastInsertRowid: Number(info[0]) || 0, changes: Number(info[1]) || 0 };
    },
  });

  return {
    sqlite: db,
    prepare: prepared,
    exec(sql) {
      db.exec(sql);
      return this;
    },
    close() { db.close(); },
    export() { return db.export(); },
  };
}
