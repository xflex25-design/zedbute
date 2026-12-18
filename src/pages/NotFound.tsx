import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Music2 } from "lucide-react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white dark:bg-neutral-950 text-black dark:text-white px-4">
      <div className="text-center max-w-md animate-fade-in">
        <div className="flex justify-center mb-6">
          <div className="h-16 w-16 rounded-md bg-black dark:bg-white flex items-center justify-center">
            <Music2 className="h-8 w-8 text-white dark:text-black" />
          </div>
        </div>
        <h1 className="mb-3 text-6xl font-bold tracking-tight">404</h1>
        <p className="mb-6 text-lg text-neutral-500 dark:text-neutral-400">Oops! This page doesn't exist.</p>
        <Button asChild variant="default" size="lg">
          <Link to="/">Return Home</Link>
        </Button>
      </div>
    </div>
  );
};

export default NotFound;
