import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { neon } from "@/integrations/neon/client";
import { useSEO } from "@/hooks/useSEO";
import { blogPosts } from "@/data/blogPosts";
import { Calendar, ArrowRight } from "lucide-react";

const Blog = () => {
  const [user, setUser] = useState<any>(null);

  useSEO({
    title: "ZedBute Blog | Music Distribution Tips for Zambian Artists",
    description:
      "Insights, guides and tips on music distribution, streaming, and growing your career as an independent Zambian artist.",
    canonical: "https://www.zedbute.com/",
    keywords: "Zambian music blog, music distribution tips, independent artist guide, Spotify Zambia",
  });

  useEffect(() => {
    neon.auth.getSession().then(({ data: { session } }) => setUser(session?.user ?? null));
    const { data: sub } = neon.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white">
      <Navbar />
      <main className="container mx-auto px-4 pt-24 pb-8 sm:pb-16">
        <header className="max-w-3xl mx-auto text-center mb-8 sm:mb-12">
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight mb-4">
            ZedBute <span className="text-neutral-500 dark:text-neutral-400">Blog</span>
          </h1>
          <p className="text-base sm:text-lg text-neutral-500 dark:text-neutral-400 px-2">
            Tips, guides, and stories about music distribution for independent Zambian and African artists.
          </p>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 max-w-6xl mx-auto">
          {blogPosts.map((post) => (
            <Card key={post.slug} className="flex flex-col rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:border-black dark:hover:border-white transition-colors">
              <CardHeader className="p-4 sm:p-6">
                <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mb-2">
                  <Calendar className="h-3 w-3" />
                  <time dateTime={post.date}>
                    {new Date(post.date).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })}
                  </time>
                </div>
                <CardTitle className="text-lg sm:text-xl leading-snug">{post.title}</CardTitle>
                <CardDescription className="line-clamp-3 text-sm sm:text-base">{post.description}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto p-4 sm:p-6">
                <Button asChild variant="default" className="w-full text-sm sm:text-base">
                  <Link to={`/blog/${post.slug}`}>
                    Read More <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      </main>
    </div>
  );
};

export default Blog;