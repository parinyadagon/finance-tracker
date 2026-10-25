import { writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { sourceBinding } from "./ft17_source_binding.mjs";

const args=process.argv.slice(2);
const argument=(name)=>{const index=args.indexOf(name);if(index<0||!args[index+1])throw new Error(`FT17 target requires ${name}`);return args[index+1];};
const runtimeRoot=resolve(argument("--runtime-root")),output=resolve(argument("--output"));
const run=(command,args,input)=>{const result=spawnSync(command,args,{cwd:runtimeRoot,input,encoding:"utf8",timeout:30_000});if(result.status!==0||result.error)throw new Error("FT17 runtime observation failed");return result.stdout.trim();};
const canonical=(path)=>resolve(path).replaceAll("\\","/").toLowerCase();
if(run("git",["status","--porcelain"])!=="")throw new Error("FT17 runtime binding requires clean runtime source");
const sourceCommit=run("git",["rev-parse","HEAD"]),project="finance-tracker-backend",configFile=resolve(runtimeRoot,"infra/compose.yaml"),services=[];
for(const service of ["postgres-preview","api-preview","web-preview","caddy"]) {
  const container=run("docker",["ps","--filter",`label=com.docker.compose.project=${project}`,"--filter",`label=com.docker.compose.service=${service}`,"--format","{{.ID}}"]);
  if(!/^[0-9a-f]{12}$/.test(container))throw new Error("FT17 runtime service must be unique and running");
  const labels=JSON.parse(run("docker",["inspect","--format","{{json .Config.Labels}}",container]));
  if(labels["com.docker.compose.project"]!==project||labels["com.docker.compose.service"]!==service||canonical(labels["com.docker.compose.project.working_dir"])!==canonical(resolve(runtimeRoot,"infra"))||canonical(labels["com.docker.compose.project.config_files"])!==canonical(configFile))throw new Error("FT17 runtime ownership/configuration mismatch");
  services.push({service,container,image:run("docker",["inspect","--format","{{.Image}}",container])});
}
const database=services.find((service)=>service.service==="postgres-preview");
const migration=Math.max(...readdirSync(resolve(runtimeRoot,"apps/backend/migrations")).flatMap((name)=>/^(\d+)_.*\.sql$/.test(name)?[Number(name.split("_")[0])]:[]));
const observed=run("docker",["exec","-i",database.container,"psql","-X","-qAt","-U","postgres","-d","finance_preview","-v","ON_ERROR_STOP=1"],"SELECT current_database()||':'||current_schema()||':'||(SELECT max(version_id)::text FROM goose_db_version WHERE is_applied);");
if(observed!==`finance_preview:public:${migration}`)throw new Error("FT17 runtime database/schema/migration mismatch");
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,JSON.stringify({runtimeRoot,origin:"https://preview.finance-tracker.localhost",project,configFile,database:"finance_preview",schema:"public",migration,sourceCommit,productionInputHash:sourceBinding(runtimeRoot,true),services},null,2)+"\n",{mode:0o600});
process.stdout.write(JSON.stringify({status:"bound",sourceCommit,migration,services:services.length})+"\n");
