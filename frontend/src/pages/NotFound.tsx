import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import Footer from "@/components/Footer";
import Navigation from "@/components/Navigation";
import { Button } from "@/components/ui/button";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Navigation />

      <main className="flex-1 flex items-center justify-center bg-brand-bg px-4 pt-24 pb-16">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
            ERROR 404
          </p>
          <h1 className="font-serif text-4xl font-normal tracking-tight text-foreground">
            Page not found
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The page you're looking for doesn't exist or may have moved.
          </p>
          <div className="pt-2">
            <Button asChild className="rounded-full px-6">
              <Link to="/">Return to home</Link>
            </Button>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default NotFound;
