/**
 * 侧栏 — 与主区主色呼应，导航更清晰
 */
import { useNavigate, useLocation } from 'react-router';
import { MessageSquare, RefreshCw, Sparkles } from 'lucide-react';

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar';

const navItems = [
  { title: '记忆检索', icon: MessageSquare, path: '/' },
  { title: '认知同步', icon: RefreshCw, path: '/sync' },
];

export function AppSidebar() {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <Sidebar collapsible="icon" className="select-none border-r border-sidebar-border/80">
      <SidebarHeader className="px-3 pb-2 pt-3">
        <SidebarMenu>
          <SidebarMenuButton className="h-auto rounded-xl py-2.5 hover:bg-sidebar-accent">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 text-lg shadow-md shadow-primary/30">
              🧠
            </div>
            <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
              <span className="truncate font-semibold tracking-tight">Yingzi OS</span>
              <span className="truncate text-[11px] text-muted-foreground">影子军师 5.0</span>
            </div>
          </SidebarMenuButton>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarSeparator className="mx-2" />

      <SidebarContent className="gap-0 px-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-[11px] uppercase tracking-wider">工作区</SidebarGroupLabel>
          <SidebarMenu className="gap-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.path;
              return (
                <SidebarMenuItem key={item.path}>
                  <SidebarMenuButton
                    onClick={() => navigate(item.path)}
                    isActive={active}
                    tooltip={item.title}
                    className="rounded-lg data-[active]:bg-sidebar-primary data-[active]:text-sidebar-primary-foreground data-[active]:shadow-sm"
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup className="mt-4">
          <SidebarGroupLabel className="text-[11px] uppercase tracking-wider">状态</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className="cursor-default rounded-lg hover:bg-transparent">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="text-xs font-medium text-emerald-800 dark:text-emerald-400">RAG 就绪</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-2.5 rounded-lg bg-sidebar-accent/60 px-2.5 py-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <span className="text-xs font-medium text-muted-foreground">会话可用</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
