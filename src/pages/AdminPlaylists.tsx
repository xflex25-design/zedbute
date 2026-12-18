import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { callAuthenticatedGet } from "@/lib/r2Upload";
import { AdminWorkspaceLayout } from "@/components/AdminWorkspaceLayout";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Plus, Pencil, Trash2, Music2, ListMusic } from "lucide-react";

interface Playlist {
  id: string;
  name: string;
  genre: string | null;
  submission_fee: number;
  is_active: boolean;
  description: string | null;
  cover_image: string | null;
}

const empty = {
  name: "",
  genre: "",
  description: "",
  cover_image: "",
  submission_fee: "30",
  is_active: true,
};

const AdminPlaylists = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Playlist | null>(null);
  const [form, setForm] = useState({ ...empty });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const init = async () => {
      const {
        data: { session },
      } = await neon.auth.getSession();
      if (!session) {
        navigate("/auth");
        return;
      }
      const { data: roles } = await neon
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id);
      let admin = !!roles?.some((r: any) => r.role === "admin");
      if (!admin) {
        try {
          const statusRes = await callAuthenticatedGet<{ isAdmin?: boolean }>("/api/auth/admin-status");
          admin = Boolean(statusRes?.isAdmin);
        } catch {
          // Keep false if unreachable
        }
      }
      setIsAdmin(admin);
      if (admin) await load();
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  async function load() {
    const { data } = await (neon as any)
      .from("playlists")
      .select("id, name, genre, description, cover_image, submission_fee, is_active")
      .order("created_at", { ascending: true });
    setPlaylists(data || []);
  }

  function startEdit(p: Playlist) {
    setEditingId(p.id);
      setForm({
        name: p.name,
        genre: p.genre || "",
        description: p.description || "",
        cover_image: p.cover_image || "",
        submission_fee: String(p.submission_fee || 0),
        is_active: p.is_active,
      });
  }

  function resetForm() {
    setEditingId(null);
    setForm({ ...empty });
  }

  async function save() {
    if (!form.name.trim()) {
      toast({ title: "Name required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        genre: form.genre.trim() || null,
        description: form.description.trim() || null,
        cover_image: form.cover_image.trim() || null,
        submission_fee: parseFloat(form.submission_fee || "0") || 0,
        is_active: form.is_active,
      };
      let error;
      if (editingId) {
        ({ error } = await (neon as any)
          .from("playlists")
          .update(payload)
          .eq("id", editingId));
      } else {
        ({ error } = await (neon as any).from("playlists").insert(payload));
      }
      if (error) throw error;
      toast({ title: editingId ? "Playlist updated" : "Playlist added" });
      resetForm();
      await load();
    } catch (err: any) {
      toast({
        title: "Save failed",
        description: err?.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  async function confirmRemove() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const { error } = await (neon as any).from("playlists").delete().eq("id", id);
    if (error) {
      toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Playlist deleted" });
      setDeleteTarget(null);
      await load();
    }
  }

  return (
    <AdminWorkspaceLayout
      activeRoute="playlists"
      breadcrumb="Admin Console / Catalog / Playlists"
      isLoading={isAdmin === null}
      isDenied={isAdmin === false}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
              <ListMusic className="h-5 w-5 text-black dark:text-white" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Playlists</h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                Create and manage curated playlists available for artist submissions.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-md border-neutral-300 dark:border-neutral-700"
            onClick={() => navigate("/admin/playlist-submissions")}
          >
            View Submissions
          </Button>
        </div>

        <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-5 sm:p-8 mb-6">
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-5 text-black dark:text-white">
            {editingId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {editingId ? "Edit Playlist" : "Add Playlist"}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-foreground">Name</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Afro Hits Zambia"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-foreground">Genre</Label>
              <Input
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                placeholder="Afrobeat"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-sm font-medium text-foreground">Description</Label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Short description shown on the playlist card"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-sm font-medium text-foreground">Cover Image URL</Label>
              <Input
                value={form.cover_image}
                onChange={(e) => setForm({ ...form, cover_image: e.target.value })}
                placeholder="https://... .jpg"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-foreground">Submission Fee (ZMW)</Label>
              <Input
                type="number"
                value={form.submission_fee}
                onChange={(e) => setForm({ ...form, submission_fee: e.target.value })}
              />
            </div>
            <div className="space-y-2 sm:col-span-2 flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-black dark:text-white">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 accent-black dark:accent-white"
                />
                Active (visible to artists)
              </label>
              <div className="flex gap-2 ml-auto">
                {editingId && (
                  <Button variant="ghost" onClick={resetForm} disabled={saving}>
                    Cancel
                  </Button>
                )}
                <Button onClick={save} disabled={saving} className="rounded-md">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editingId ? "Update" : "Add"}
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {playlists.map((p) => (
            <div
              key={p.id}
              className="group flex flex-wrap items-center gap-4 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-4 transition-colors hover:border-black dark:hover:border-white"
            >
              {p.cover_image ? (
                <img
                  src={p.cover_image}
                  alt={p.name}
                  className="w-16 h-16 object-cover rounded-md shrink-0 border border-neutral-200 dark:border-neutral-800"
                />
              ) : (
                <div className="w-16 h-16 rounded-md bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center shrink-0">
                  <Music2 className="h-6 w-6 text-neutral-500" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="font-semibold flex items-center gap-2 text-foreground">
                  {p.name}
                  {!p.is_active && (
                    <Badge variant="secondary">Inactive</Badge>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {p.genre || "No genre"} | K{p.submission_fee}
                </p>
                {p.description && (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                    {p.description}
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => startEdit(p)}>
                  <Pencil className="h-4 w-4 mr-1" /> Edit
                </Button>
                <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(p)} className="rounded-md">
                  <Trash2 className="h-4 w-4 mr-1" /> Delete
                </Button>
              </div>
            </div>
          ))}
          {playlists.length === 0 && (
            <div className="text-center py-12 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <Music2 className="mx-auto h-12 w-12 text-neutral-400 mb-3" />
              <p className="text-neutral-600 dark:text-neutral-400">No playlists yet.</p>
            </div>
          )}
        </div>
      </div>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm rounded-md border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-black dark:text-white">
          <DialogHeader>
            <DialogTitle>Delete Playlist</DialogTitle>
            <DialogDescription className="text-xs text-neutral-600 dark:text-neutral-400">
              Are you sure you want to delete "{deleteTarget?.name}"? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-md" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" className="rounded-md" onClick={confirmRemove}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminWorkspaceLayout>
  );
};

export default AdminPlaylists;
