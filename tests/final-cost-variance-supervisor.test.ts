import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// F2-71: the Final Cost Reconciliation box is shown to Supervisors, so the
// database function must accept a Supervisor for their own facility. The test
// reads the newest migration that defines the function, the same way the
// database applies migrations in file-name order.
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const latestDefinition = readdirSync(migrationDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => ({ name, sql: read(`supabase/migrations/${name}`) }))
  .filter(({ sql }) => sql.includes("function public.approve_work_order_final_cost_variance"))
  .at(-1);

const workspace = read("components/work-orders/release-one-workspace.tsx");

describe("F2-71 Supervisor can authorise a final-cost variance", () => {
  it("has a migration that defines the variance approval", () => {
    expect(latestDefinition?.name).toBeTruthy();
  });

  it("accepts the Supervisor in the role list", () => {
    expect(latestDefinition?.sql).toContain("'approver','supervisor','facility_manager','administrator'");
  });

  it("checks the Supervisor belongs to the Work Order's facility", () => {
    expect(latestDefinition?.sql).toContain("actor->>'role'='supervisor' and not public.approval_facility_permitted(w.facility_id)");
  });

  it("keeps the self-approval ban and the approval note", () => {
    expect(latestDefinition?.sql).toContain("SELF_APPROVAL_DENIED");
    expect(latestDefinition?.sql).toContain("An approval note is required.");
  });

  it("replaces only the scope core and leaves the public scope wrapper in place", () => {
    expect(latestDefinition?.sql).toContain("revoke all on function public.approve_work_order_final_cost_variance_r1_scope_core(uuid,text) from public, anon, authenticated, service_role");
    expect(latestDefinition?.sql).not.toContain("create or replace function public.approve_work_order_final_cost_variance(");
    expect(latestDefinition?.sql).toContain("position('release1_work_order_visible' in wrapper_def)");
    expect(latestDefinition?.sql).toContain("approve_work_order_final_cost_variance is no longer the scope wrapper");
  });

  it("shows the variance box to the same roles the database accepts", () => {
    expect(workspace).toContain('const approver=["approver","supervisor","facility_manager","administrator"].includes(role)');
    expect(workspace).toContain('data.finalCost?.status==="variance_pending"');
  });
});
