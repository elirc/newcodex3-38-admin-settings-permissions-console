const settings = [
  { key: "sso_required", value: "false", version: 1 },
  { key: "invoice_email", value: "billing@example.com", version: 3 },
  { key: "data_retention_days", value: "365", version: 2 }
];

export default function App() {
  return (
    <main>
      <header>
        <h1>Admin Console</h1>
        <p>Roles, granular permissions, versioned settings, and audit trails.</p>
      </header>
      <section className="layout">
        <aside>
          {["General", "Members", "Billing", "Security", "Audit"].map((item) => <button key={item}>{item}</button>)}
        </aside>
        <div className="panel">
          {settings.map((setting) => (
            <article key={setting.key}>
              <div><strong>{setting.key}</strong><span>Version {setting.version}</span></div>
              <code>{setting.value}</code>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
