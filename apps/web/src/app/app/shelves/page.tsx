'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Layers, Loader2, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, loadWardrobe, mediaUrl } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { categoryLabel, type Garment, type Shelf } from '@/lib/types';

const SHELF_COLORS = ['#6b21a8', '#1e1e1e', '#2f5d9e', '#3f7d54', '#b03030', '#d9782f'];

export default function ShelvesPage() {
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(SHELF_COLORS[0]);
  const [selectedShelf, setSelectedShelf] = useState<string | null>(null);
  const [members, setMembers] = useState<string[] | null>(null);
  const [changingMembers, setChangingMembers] = useState(false);
  const [selectedGarments, setSelectedGarments] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shelfList, garmentPage] = await Promise.all([
        api.get<Shelf[]>('/shelves'),
        loadWardrobe(),
      ]);
      setShelves(shelfList ?? []);
      setGarments(garmentPage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar as prateleiras.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getSession().accessToken;
    if (!token) return;
    api.setToken(token);
    void load();
  }, [load]);

  useEffect(() => {
    if (!selectedShelf) return;
    let active = true;
    setMembers(null);
    setSelectedGarments([]);
    void api.get<Array<{ garment_id: string }>>('/shelves/' + selectedShelf + '/items')
      .then((items) => { if (active) setMembers(items.map((item) => item.garment_id)); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Falha ao abrir coleção.'); });
    return () => { active = false; };
  }, [selectedShelf]);

  async function removeMember(garmentId: string) {
    if (!selectedShelf || changingMembers) return;
    setChangingMembers(true);
    try {
      await api.delete('/shelves/' + selectedShelf + '/items/' + garmentId);
      setMembers((items) => items?.filter((item) => item !== garmentId) ?? []);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao remover peça da coleção.');
    } finally {
      setChangingMembers(false);
    }
  }

  async function createShelf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Dê um nome para a prateleira.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const shelf = await api.post<Shelf>('/shelves', {
        name: name.trim(),
        description: description.trim() || null,
        color,
      });
      setShelves((prev) => [...prev, shelf]);
      setName('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a prateleira.');
    } finally {
      setSaving(false);
    }
  }

  async function removeShelf(shelf: Shelf) {
    if (!window.confirm(`Excluir a prateleira "${shelf.name}"?`)) return;
    try {
      await api.delete(`/shelves/${shelf.id}`);
      setShelves((prev) => prev.filter((item) => item.id !== shelf.id));
      if (selectedShelf === shelf.id) setSelectedShelf(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir a prateleira.');
    }
  }

  async function addSelectedToShelf() {
    if (!selectedShelf || selectedGarments.length === 0 || changingMembers) return;
    setChangingMembers(true);
    try {
      await api.post(`/shelves/${selectedShelf}/items`, { garment_ids: selectedGarments });
      setMembers((items) => [...new Set([...(items ?? []), ...selectedGarments])]);
      setSelectedGarments([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao adicionar peças à coleção.');
    } finally {
      setChangingMembers(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs uppercase tracking-[0.3em] text-primary/70">Prateleiras</p>
        <h1 className="mt-2 font-display text-3xl text-foreground">Minhas coleções</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Agrupe suas peças para o trabalho, uma viagem ou um estilo que você gosta.
        </p>
      </header>

      {error && (
        <p className="rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Nova coleção</CardTitle>
          <CardDescription>Nome, descrição e cor de identificação.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createShelf} className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Nome *"
              required
              placeholder="Ex.: Trabalho"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Input
              label="Descrição"
              placeholder="Peças para o escritório"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium">Cor</span>
              <div className="flex gap-2">
                {SHELF_COLORS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-label={`Selecionar cor ${option}`}
                    onClick={() => setColor(option)}
                    className={
                      color === option
                        ? 'h-8 w-8 rounded-full ring-2 ring-ring ring-offset-2'
                        : 'h-8 w-8 rounded-full'
                    }
                    style={{ backgroundColor: option }}
                  />
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" loading={saving}>
                <Plus className="mr-2 h-4 w-4" />
                Criar prateleira
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando prateleiras…
        </p>
      )}

      {!loading && shelves.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Nenhuma prateleira criada ainda.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shelves.map((shelf) => (
          <Card key={shelf.id}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: shelf.color }}
                >
                  <Layers className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">{shelf.name}</CardTitle>
                  <CardDescription>{shelf.garment_count} peça(s)</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {shelf.description && (
                <p className="text-sm text-muted-foreground">{shelf.description}</p>
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={changingMembers}
                  variant={selectedShelf === shelf.id ? 'default' : 'outline'}
                  onClick={() =>
                    setSelectedShelf((current) => (current === shelf.id ? null : shelf.id))
                  }
                >
                  {selectedShelf === shelf.id ? 'Fechar coleção' : 'Abrir coleção'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={'Excluir coleção ' + shelf.name}
                  disabled={changingMembers || shelf.is_system}
                  onClick={() => void removeShelf(shelf)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {selectedShelf && (
        <Card>
          <CardHeader>
            <CardTitle>{shelves.find((shelf) => shelf.id === selectedShelf)?.name ?? 'Coleção'}</CardTitle>
            <CardDescription>Selecione peças para adicionar ou remova peças desta coleção.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {members === null && !error && <p role="status" className="text-sm text-muted-foreground">Carregando coleção…</p>}
            {members && members.length > 0 && (
              <ul className="grid gap-2 sm:grid-cols-2">
                {members.map((id) => {
                  const piece = garments.find((garment) => garment.id === id);
                  const image = piece?.images.find((photo) => photo.is_primary) ?? piece?.images[0];
                  const src = mediaUrl(image?.thumbnail_url ?? image?.url);
                  return (
                    <li key={id} className="flex items-center gap-2 rounded-xl border border-border p-2 text-sm">
                      {src && <img src={src} alt="" loading="lazy" className="h-10 w-10 rounded-lg object-cover" />}
                      <span className="min-w-0 flex-1 truncate">{piece?.name ?? 'Peça arquivada'}</span>
                      <Button type="button" size="sm" variant="ghost" disabled={changingMembers}
                        aria-label={'Remover ' + (piece?.name ?? 'peça') + ' da coleção'}
                        onClick={() => void removeMember(id)}><Trash2 className="h-4 w-4" /></Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {garments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Cadastre peças no guarda-roupa antes de montar prateleiras.
              </p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {members && garments.filter((garment) => !members.includes(garment.id)).map((garment) => (
                  <li key={garment.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent/50">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[hsl(var(--primary))]"
                        checked={selectedGarments.includes(garment.id)}
                        onChange={(event) =>
                          setSelectedGarments((prev) =>
                            event.target.checked
                              ? [...prev, garment.id]
                              : prev.filter((id) => id !== garment.id)
                          )
                        }
                      />
                      <span className="flex-1 truncate text-foreground">{garment.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {categoryLabel(garment.category)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <Button
              onClick={() => void addSelectedToShelf()}
              disabled={selectedGarments.length === 0 || changingMembers || members === null}
            >
              Adicionar {selectedGarments.length || ''} peça(s)
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
