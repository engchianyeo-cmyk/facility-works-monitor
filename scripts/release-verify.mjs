import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { createClient } from "@supabase/supabase-js";

const root = process.cwd();
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const localProject = "fmworks-local-uat";
const localDatabaseContainer = `supabase_db_${localProject}`;
const baseURL = "http://localhost:3099";
const waitBuffer = new Int32Array(new SharedArrayBuffer(4));
const verificationManifest = "supabase/bootstrap/fresh-install-manifest.txt";
let localSupabaseStarted = false;

function run(command, args, options = {}) {
  const label = options.label ?? `${command} ${args.join(" ")}`;
  console.log(`\n[release:verify] ${label}`);
  const result = spawnSync(command, args, {
    cwd: root,
    env: options.env ?? process.env,
    input: options.input,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : options.input ? ["pipe", "inherit", "inherit"] : "inherit",
    shell: process.platform === "win32" && command.endsWith(".cmd"),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (options.capture) process.stderr.write(result.stderr ?? "");
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
  return options.capture ? result.stdout : "";
}

function sql(path) {
  run("docker", ["exec", "-i", localDatabaseContainer, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], {
    label: `apply ${path}`,
    input: readFileSync(path, "utf8"),
  });
}

function parseSupabaseEnvironment(output) {
  const start = output.indexOf("{");
  if (start >= 0) {
    const parsed = JSON.parse(output.slice(start));
    return parsed;
  }
  return Object.fromEntries(output.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^([A-Z_]+)="?(.*?)"?$/);
    return match ? [[match[1], match[2]]] : [];
  }));
}

async function seedSyntheticIdentities(environment) {
  const url = environment.API_URL;
  const serviceKey = environment.SERVICE_ROLE_KEY ?? environment.SECRET_KEY;
  if (!url || !serviceKey) throw new Error("Local Supabase did not expose an API URL and service key.");
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const password = "Pilot-Synthetic-2026!";
  const pendingPassword = "Pilot-Pending-2026!";
  const identities = [
    ["administrator", "pilot.admin@example.test", password, "Pilot Administrator"],
    ["supervisor", "pilot.supervisor@example.test", password, "Pilot Supervisor"],
    ["approver", "pilot.approver@example.test", password, "Pilot Approver"],
    ["initiator", "pilot.initiator@example.test", password, "Pilot Initiator"],
    ["technician", "pilot.technician@example.test", password, "Pilot Technician"],
    ["technician", "pilot.technician2@example.test", password, "Pilot Technician Two"],
    ["facility_manager", "pilot.facility-manager@example.test", password, "Pilot Facility Manager"],
    ["reviewer", "pilot.reviewer@example.test", password, "Pilot Reviewer"],
    ["finance", "pilot.finance@example.test", password, "Pilot Finance"],
    ["reviewer", "pilot.pending@example.test", pendingPassword, "Pilot Password Pending"],
  ];
  const created = [];
  for (const [role, email, credential, displayName] of identities) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: credential,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (error || !data.user) throw new Error(`Unable to create synthetic ${role}: ${error?.message ?? "missing user"}`);
    created.push({ role, email, password: credential, displayName, id: data.user.id });
  }
  const values = created.map((identity) =>
    `('${identity.id}'::uuid,'${identity.role}'::text,'${identity.displayName.replaceAll("'", "''")}'::text,${identity.email === "pilot.pending@example.test" ? "true" : "false"})`,
  ).join(",\n");
  const setup = `
begin;
select pg_catalog.set_config('fmworks.profile_admin_rpc','on',true);
update public.profiles as profile
set role = seed.role, display_name = seed.display_name, is_active = true, deleted_at = null
from (values ${values}) as seed(id,role,display_name,password_pending)
where profile.id = seed.id;
  select pg_catalog.set_config('fmworks.profile_admin_rpc','off',true);
select pg_catalog.set_config('fmworks.profile_admin_rpc','on',true);
  select pg_catalog.set_config('fmworks.password_change_completion','on',true);
update public.profiles as profile
set password_change_required = seed.password_pending
from (values ${values}) as seed(id,role,display_name,password_pending)
where profile.id = seed.id;
  select pg_catalog.set_config('fmworks.password_change_completion','off',true);
select pg_catalog.set_config('fmworks.profile_admin_rpc','off',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select site.id,seed.id,seed.role,
  (select id from public.profiles where email='pilot.admin@example.test')
from public.sites site cross join (values ${values}) as seed(id,role,display_name,password_pending)
where site.is_active and seed.role in ('technician','approver','supervisor','facility_manager','finance')
on conflict do nothing;
commit;`;
  run("docker", ["exec", "-i", localDatabaseContainer, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], {
    label: "activate synthetic Pilot identities",
    input: setup,
  });
  return {
    E2E_SYNTHETIC_RUN_ID: randomUUID(),
    E2E_ADMIN_EMAIL: "pilot.admin@example.test",
    E2E_ADMIN_PASSWORD: password,
    E2E_SUPERVISOR_EMAIL: "pilot.supervisor@example.test",
    E2E_SUPERVISOR_PASSWORD: password,
    E2E_APPROVER_EMAIL: "pilot.approver@example.test",
    E2E_APPROVER_PASSWORD: password,
    E2E_INITIATOR_EMAIL: "pilot.initiator@example.test",
    E2E_INITIATOR_PASSWORD: password,
    E2E_TECHNICIAN_EMAIL: "pilot.technician@example.test",
    E2E_TECHNICIAN_PASSWORD: password,
    E2E_TECHNICIAN2_EMAIL: "pilot.technician2@example.test",
    E2E_TECHNICIAN2_PASSWORD: password,
    E2E_FACILITY_MANAGER_EMAIL: "pilot.facility-manager@example.test",
    E2E_FACILITY_MANAGER_PASSWORD: password,
    E2E_REVIEWER_EMAIL: "pilot.reviewer@example.test",
    E2E_REVIEWER_PASSWORD: password,
    E2E_FINANCE_EMAIL: "pilot.finance@example.test",
    E2E_FINANCE_PASSWORD: password,
    E2E_PENDING_EMAIL: "pilot.pending@example.test",
    E2E_PENDING_PASSWORD: pendingPassword,
    E2E_PENDING_NEW_PASSWORD: "Pilot-Pending-Private-2026!",
  };
}

function runSqlRegressions() {
  const runners = [
    "tests/sql/run_0020_chain.sh",
    "tests/sql/run_0021_fresh_install.sh",
    "tests/sql/run_0022_uat_material_defect_remediation.sh",
    "tests/sql/run_auth_preserving_fresh_install.sh",
    "tests/sql/run_0023_first_administrator_bootstrap.sh",
    "tests/sql/run_0024_department_master_data_baseline.sh",
    "tests/sql/run_0025_work_order_uat_dataset.sh",
    "tests/sql/run_0025_sla_reporting_foundation.sh",
    "tests/sql/run_0026_sla_document_intelligence_staffing.sh",
    "tests/sql/run_0027_enterprise_ai_document_gateway.sh",
    "tests/sql/run_release_1_populated_preview_upgrade.sh",
  ];
  for (const runner of runners) {
    const name = `fmworks-release-${runner.match(/run_(.+)\.sh$/)[1].replaceAll("_", "-")}-${process.pid}`;
    try {
      run("docker", ["run", "--name", name, "--tmpfs", "/var/lib/postgresql/data:rw,noexec,nosuid,size=512m", "-e", "POSTGRES_PASSWORD=local-verification-only", "-v", `${root}:/workspace`, "-d", "postgres:15"], { label: `start disposable database for ${runner}` });
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const logs = spawnSync("docker", ["logs", name], { encoding: "utf8" });
        const output = `${logs.stdout ?? ""}\n${logs.stderr ?? ""}`;
        const initComplete = output.includes("PostgreSQL init process complete; ready for start up.");
        const finalReady = initComplete &&
          output.slice(output.indexOf("PostgreSQL init process complete; ready for start up."))
            .includes("database system is ready to accept connections");
        const query = finalReady
          ? spawnSync("docker", ["exec", name, "psql", "-X", "-U", "postgres", "-d", "postgres", "-c", "select 1;"], { stdio: "ignore" })
          : null;
        if (query?.status === 0) break;
        if (attempt === 119) throw new Error(`Disposable database for ${runner} did not become stably ready.`);
        Atomics.wait(waitBuffer, 0, 0, 250);
      }
      run("docker", ["exec", name, "sh", `/workspace/${runner}`], { label: `SQL/security regression ${runner}` });
    } finally {
      spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    }
  }
}

async function main() {
  run(npm, ["run", "typecheck"]);
  run(npm, ["run", "lint"]);
  run(npm, ["run", "test"]);
  runSqlRegressions();
  run(npm, ["run", "build"]);
  localSupabaseStarted = true;
  run(npx, ["supabase", "start"], { label: "start isolated local Supabase" });
  run(npx, ["supabase", "db", "reset", "--local", "--no-seed"], { label: "reset isolated local Supabase" });
  const chain = readFileSync(verificationManifest, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  for (const path of chain) sql(path);
  const status = run(npx, ["supabase", "status", "-o", "json"], { capture: true, label: "read isolated Supabase test endpoints" });
  const localEnvironment = parseSupabaseEnvironment(status);
  const identities = await seedSyntheticIdentities(localEnvironment);
  sql("supabase/uat/008_work_order_uat_dataset.sql");
  sql("supabase/uat/010_sla_document_staffing_dataset.sql");
  sql("supabase/uat/011_ai_document_gateway_dataset.sql");
  sql("supabase/uat/012_lifecycle_v2_dataset.sql");
  sql("tests/sql/release_1_field_owner_isolation.test.sql");
  sql("tests/sql/configurable_procurement_policy.test.sql");
  sql("tests/sql/audited_contractor_administration.test.sql");
  sql("tests/sql/release_1_security_catalog.test.sql");
  sql("tests/sql/release_1_three_quotation_current_schema.test.sql");
  sql("tests/sql/release_1_financial_current_schema.test.sql");
  sql("tests/sql/release_1_commercial_scope.test.sql");
  sql("tests/sql/release_1_incident_evidence_lifecycle.test.sql");
  sql("tests/sql/release_1_incident_terminal_authority.test.sql");
  sql("tests/sql/field_evidence_media.test.sql");
  sql("tests/sql/lifecycle_v2_foundations.test.sql");
  sql("tests/sql/lifecycle_v2_creation_approval.test.sql");
  sql("tests/sql/lifecycle_v2_review_finance.test.sql");
  sql("tests/sql/lifecycle_v2_screen_support.test.sql");
  sql("tests/sql/lifecycle_v2_in_house.test.sql");
  sql("tests/sql/lifecycle_v2_site_location.test.sql");
  sql("tests/sql/lifecycle_v2_facility_settings.test.sql");
  sql("tests/sql/lifecycle_v2_supporting_document.test.sql");
  sql("tests/sql/facility_setup.test.sql");
  sql("tests/sql/contractor_admission.test.sql");
  sql("tests/sql/notices_finance_register.test.sql");
  sql("tests/sql/site_sla.test.sql");
  sql("tests/sql/named_second_technician.test.sql");
  sql("tests/sql/facility_administrators.test.sql");
  sql("tests/sql/fault_library.test.sql");
  sql("tests/sql/sla_per_facility.test.sql");
  sql("tests/sql/assistant_learning.test.sql");
  sql("tests/sql/maintenance_plan.test.sql");
  sql("tests/sql/pm_automation.test.sql");
  sql("tests/sql/daily_round.test.sql");
  sql("tests/sql/planned_work_ready.test.sql");
  sql("tests/sql/facility_on_call.test.sql");
  sql("tests/sql/admin_password_reset.test.sql");
  sql("tests/sql/facility_manager_views.test.sql");
  sql("tests/sql/shift_roster.test.sql");
  sql("tests/sql/facility_manager_pm_mode.test.sql");
  sql("tests/sql/weekly_checks.test.sql");
  sql("tests/sql/shift_duties.test.sql");
  sql("tests/sql/job_checklists.test.sql");
  sql("tests/sql/facility_readiness.test.sql");
  sql("tests/sql/sheet_imports.test.sql");
  sql("tests/sql/staff_labels.test.sql");
  sql("tests/sql/technician_does_the_work.test.sql");
  sql("tests/sql/checking_partner.test.sql");
  sql("tests/sql/pm_job_titles.test.sql");
  sql("tests/sql/reading_ranges_required.test.sql");
  sql("tests/sql/duty_takeover.test.sql");
  sql("tests/sql/lead_name_follows.test.sql");
  sql("tests/sql/duplicate_without_notes.test.sql");
  sql("tests/sql/copied_parties_facility.test.sql");
  sql("tests/sql/finance_notice_guard_alert.test.sql");
  sql("tests/sql/draft_takeover.test.sql");
  const env = {
    ...process.env,
    ...identities,
    NEXT_PUBLIC_SUPABASE_URL: localEnvironment.API_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: localEnvironment.ANON_KEY ?? localEnvironment.PUBLISHABLE_KEY,
    SUPABASE_SERVICE_ROLE_KEY: localEnvironment.SERVICE_ROLE_KEY ?? localEnvironment.SECRET_KEY,
    NEXT_PUBLIC_APP_URL: baseURL,
    PLAYWRIGHT_TEST_BASE_URL: baseURL,
    CI: "1",
  };
  run(npx, ["playwright", "test"], { env, label: "authenticated Playwright Pilot acceptance" });
  run("git", ["diff", "--check"], { label: "diff hygiene" });
  console.log("\n[release:verify] PASS -- all release gates completed against isolated/synthetic data.");
}

main().catch((error) => {
  console.error(`\n[release:verify] FAIL -- ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}).finally(() => {
  if (!localSupabaseStarted) return;
  console.log("\n[release:verify] stop isolated local Supabase without retaining disposable data");
  const stopped = spawnSync(npx, ["supabase", "stop", "--no-backup"], {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (stopped.error || stopped.status !== 0) {
    const reason = stopped.error ? stopped.error.message : `exit code ${stopped.status}`;
    console.error(`[release:verify] Disposable Supabase cleanup failed (${reason}). Run: npx supabase stop --no-backup`);
    process.exitCode = 1;
  }
});
