import { demoLogin, getSession } from "@/lib/server/session";
import { App } from "@/components/App";
import { Login } from "@/components/Login";
export const dynamic = "force-dynamic";
export default async function Page() { return (await getSession()) ? <App /> : <Login demo={demoLogin()} />; }
