// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import RemoveAppConfirm from "@/components/personal-apps/RemoveAppConfirm";
import { dataResourcesClient, DataApiError } from "@/api/dataResourcesClient";
vi.mock("@/api/dataResourcesClient", async (original) => ({...await original<typeof import("@/api/dataResourcesClient")>(), dataResourcesClient:{requirements:vi.fn()}}));
const container=document.createElement("div");
let root:ReturnType<typeof createRoot>;
afterEach(()=>{act(()=>root.unmount());vi.clearAllMocks();});
it("keeps legacy deletion copy while disabled and distinguishes independent data when enabled",async()=>{
  vi.mocked(dataResourcesClient.requirements).mockRejectedValueOnce(new DataApiError(404,"not_found"));
  root=createRoot(container);
  const render=async(id:string)=>act(async()=>root.render(<RemoveAppConfirm appName="Notes" sets={[{instance:{instance_id:id,created_at:"2026-09-09"} as never,preview:null,pending:false,failed:false}]} busy={false} onCancel={()=>{}} onRemove={()=>{}}/>));
  await render("disabled");
  expect(container.textContent).toContain("permanently deletes all of it");
  expect(container.textContent).not.toContain("Connected independent data");
  vi.mocked(dataResourcesClient.requirements).mockResolvedValueOnce({schema_id:"s",instance_epoch:0,ready:true,requirements:[]});
  await render("enabled");
  expect(container.textContent).toContain("permanently deletes its internal app data");
  expect(container.textContent).toContain("Connected independent data will remain");
});
