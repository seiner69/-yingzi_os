import { Outlet } from 'react-router';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from './AppSidebar';

export function MainLayout() {
  return (
    <SidebarProvider
      style={{ '--sidebar-width-icon': '72px' } as React.CSSProperties}
      className="flex h-screen w-full bg-sidebar"
    >
      <AppSidebar />
      <SidebarInset className="app-workspace flex flex-1 flex-col overflow-hidden border-l border-border/60 shadow-[inset_1px_0_0_0_oklch(1_0_0_/0.5)] dark:shadow-none">
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}
