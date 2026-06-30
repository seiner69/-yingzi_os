/**
 * 侧栏 — 与主区主色呼应，导航更清晰
 */
import { useNavigate, useLocation } from 'react-router';
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, MessageSquare, RefreshCw, Sparkles } from 'lucide-react';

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
import { systemStatus } from '@/api/backend';

const navItems = [
  { title: '记忆检索', icon: MessageSquare, path: '/' },
  { title: '认知同步', icon: RefreshCw, path: '/sync' },
];

export function AppSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [health, setHealth] = useState<'checking' | 'ready' | 'not-ready' | 'down'>('checking');
  const [memoryCount, setMemoryCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const data = await systemStatus();
        if (!cancelled) setHealth(data.rag_ready ? 'ready' : 'not-ready');
        if (!cancelled) setMemoryCount(data.memory_count);
      } catch {
        if (!cancelled) setHealth('down');
        if (!cancelled) setMemoryCount(null);
      }
    }

    check();
    const timer = window.setInterval(check, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const statusView = {
    checking: {
      icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />,
      label: '检查中',
      className: 'text-muted-foreground',
      footer: '连接检测中',
      dot: 'bg-muted-foreground',
    },
    ready: {
      icon: <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" />,
      label: 'RAG 就绪',
      className: 'text-emerald-800 dark:text-emerald-400',
      footer: memoryCount === null ? '后端可用' : `记忆 ${memoryCount} 条`,
      dot: 'bg-emerald-500',
    },
    'not-ready': {
      icon: <RefreshCw className="h-4 w-4 shrink-0 text-amber-600" />,
      label: 'RAG 启动中',
      className: 'text-amber-800 dark:text-amber-400',
      footer: '模型加载中',
      dot: 'bg-amber-500',
    },
    down: {
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />,
      label: '后端离线',
      className: 'text-destructive',
      footer: '需启动 server.py',
      dot: 'bg-destructive',
    },
  }[health];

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
                {statusView.icon}
                <span className={`text-xs font-medium ${statusView.className}`}>{statusView.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-2.5 rounded-lg bg-sidebar-accent/60 px-2.5 py-2">
          <span className="relative flex h-2 w-2 shrink-0">
            {health === 'ready' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${statusView.dot}`} />
          </span>
          <span className="text-xs font-medium text-muted-foreground">{statusView.footer}</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
