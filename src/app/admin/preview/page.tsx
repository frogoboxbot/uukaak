import { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentDictionary } from "@/lib/i18n-server";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getMusicList, getToggleList, getMonetizeConfig, getAllProjectFolders } from "@/lib/lo-cms";
import { Header } from "@/app/_components/header";
import { Footer } from "@/app/_components/footer";
import { CatalogPreview } from "@/app/_components/catalog-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Preview Data JSON — UukAak JSON CMS",
  description: "Preview internal terproteksi untuk data JSON src/data/lo",
};

export default async function AdminPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string }>;
}) {
  const isAuth = await isAdminAuthenticated();
  if (!isAuth) {
    redirect("/admin/login");
  }

  const { folder: targetFolder } = await searchParams;
  const { dict } = await getCurrentDictionary();

  const projectFolders = await getAllProjectFolders();
  const { items: musicList, selectedFolder } = await getMusicList(targetFolder);
  const { items: toggleList } = await getToggleList(selectedFolder);
  const { config: monetizeConfig } = await getMonetizeConfig(selectedFolder);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 font-sans selection:bg-indigo-500 selection:text-white">
      <Header appName={dict.common.appName} dictNav={dict.nav} isAuthenticated={true} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{dict.home.previewTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{dict.home.previewDesc}</p>
        </div>

        <CatalogPreview
          musicList={musicList}
          toggleList={toggleList}
          monetizeConfig={monetizeConfig}
          projectFolders={projectFolders}
          currentFolder={selectedFolder}
          dictCms={dict.cms}
          basePath="/admin/preview"
        />
      </main>

      <Footer appName={dict.common.appName} dictFooter={dict.footer} />
    </div>
  );
}
