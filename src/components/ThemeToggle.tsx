import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Moon, SunMedium } from "lucide-react";
import { cn } from "@/lib/utils";

interface ThemeToggleProps {
  onBlackSurface?: boolean;
  className?: string;
}

export const ThemeToggle = ({ onBlackSurface = false, className }: ThemeToggleProps) => {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const surfaceClass = onBlackSurface
    ? "border-white/25 bg-black text-white hover:bg-white/10 hover:text-white hover:border-white/40"
    : "";

  if (!mounted) {
    return (
      <Button variant="outline" size="sm" disabled className={cn(surfaceClass, className)}>
        <SunMedium className="h-4 w-4" />
      </Button>
    );
  }

  const currentTheme = theme === "system" ? resolvedTheme : theme;
  const nextTheme = currentTheme === "dark" ? "light" : "dark";

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => setTheme(nextTheme)}
      className={cn("gap-2", surfaceClass, className)}
      aria-label="Toggle theme"
    >
      {currentTheme === "dark" ? (
        <SunMedium className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
      {currentTheme === "dark" ? "Light" : "Dark"}
    </Button>
  );
};
