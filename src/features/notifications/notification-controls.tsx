export function NotificationControls({configured}: {configured: boolean}) {
  return <div className="space-y-2 text-sm">
    <p>Browser push notifications are off.</p>
    <p>One email briefing at 9 AM Indianapolis time when bills or payday need attention.</p>
    <p className="text-muted-foreground">{configured ? "Email configuration present." : "Email delivery needs server configuration."}</p>
  </div>;
}
