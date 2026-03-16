'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { parseDSL } from '@/lib/dsl/parser';
import { layoutDiagram } from '@/lib/dsl/layout';
import { DiagramRenderer } from '@/components/DiagramRenderer';
import { DEFAULT_DIAGRAM } from '@/lib/dsl/types';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { 
  Download, 
  Share2, 
  Check, 
  Monitor,
  Maximize2,
  HelpCircle,
  Waves,
  Sparkles
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

// Fun taglines that rotate
const TAGLINES = [
  "BPMN diagrams, the chill way",
  "Flow charts, but make it cozy",
  "Mermaid's laid-back cousin",
  "Diagrams at manatee speed",
  "Zero stress diagramming",
  "Sea you later, complex tools",
];

// Get initial DSL from URL or default
function getInitialDSL(): string {
  if (typeof window === 'undefined') return DEFAULT_DIAGRAM;
  const params = new URLSearchParams(window.location.search);
  const data = params.get('d');
  if (data) {
    try {
      return decodeURIComponent(atob(data)) || DEFAULT_DIAGRAM;
    } catch {
      return DEFAULT_DIAGRAM;
    }
  }
  return DEFAULT_DIAGRAM;
}

// Get initial mobile state
function getInitialIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768;
}

export default function Home() {
  const [dslText, setDslText] = useState(getInitialDSL);
  const [viewMode, setViewMode] = useState<'split' | 'diagram' | 'code'>('split');
  const [copied, setCopied] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [isMobile, setIsMobile] = useState(getInitialIsMobile);
  const [tagline] = useState(() => TAGLINES[Math.floor(Math.random() * TAGLINES.length)]);
  
  // Handle resize for mobile detection
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Parse and layout diagram
  const layoutFlow = useMemo(() => {
    try {
      const diagram = parseDSL(dslText);
      return layoutDiagram(diagram.flow);
    } catch (e) {
      console.error('Parse error:', e);
      return { nodes: [], edges: [], bounds: { width: 400, height: 300 } };
    }
  }, [dslText]);

  const handleCopy = async () => {
    try {
      const encoded = btoa(encodeURIComponent(dslText));
      const url = new URL(window.location.href.split('?')[0]);
      url.searchParams.set('d', encoded);
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error('Failed to copy:', e);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([dslText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'diagram.manatee';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        setDslText(text);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="border-b bg-card/80 backdrop-blur-sm shrink-0">
        <div className="px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            {/* Manatee mascot */}
            <div 
              className="w-10 h-10 rounded-2xl flex items-center justify-center shadow-md"
              style={{ 
                background: 'linear-gradient(135deg, #14b8a6 0%, #0ea5e9 50%, #6366f1 100%)',
                animation: 'gentle-bob 6s ease-in-out infinite'
              }}
            >
              <span className="text-2xl">🦭</span>
            </div>
            <div>
              <h1 
                className="text-xl font-bold tracking-tight"
                style={{ 
                  background: 'linear-gradient(to right, #0d9488, #0891b2, #0d9488)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  backgroundClip: 'text'
                }}
              >
                Manatee
              </h1>
              <p className="text-xs text-muted-foreground -mt-0.5 hidden sm:block">
                {tagline}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View mode toggle */}
            <div className="flex items-center border rounded-xl p-1 bg-muted/30">
              <Button
                variant={viewMode === 'code' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('code')}
                className="gap-1.5 rounded-lg"
              >
                <Waves className="w-4 h-4" />
                <span className="hidden sm:inline">Code</span>
              </Button>
              <Button
                variant={viewMode === 'split' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('split')}
                className="gap-1.5 hidden sm:flex rounded-lg"
              >
                <Monitor className="w-4 h-4" />
                <span className="hidden sm:inline">Split</span>
              </Button>
              <Button
                variant={viewMode === 'diagram' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('diagram')}
                className="gap-1.5 rounded-lg"
              >
                <Maximize2 className="w-4 h-4" />
                <span className="hidden sm:inline">Diagram</span>
              </Button>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2">
              <label className="cursor-pointer">
                <input
                  type="file"
                  accept=".txt,.manatee,.bpmn"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <Button variant="outline" size="sm" asChild className="rounded-lg">
                  <span>Import</span>
                </Button>
              </label>
              
              <Button variant="outline" size="sm" onClick={handleDownload} className="rounded-lg">
                <Download className="w-4 h-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Export</span>
              </Button>

              <Button 
                variant={copied ? "default" : "outline"} 
                size="sm" 
                onClick={handleCopy}
                className="rounded-lg"
              >
                {copied ? (
                  <>
                    <Sparkles className="w-4 h-4 sm:mr-1.5" />
                    <span className="hidden sm:inline">Shared!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4 sm:mr-1.5" />
                    <span className="hidden sm:inline">Share</span>
                  </>
                )}
              </Button>

              <Dialog open={showHelp} onOpenChange={setShowHelp}>
                <DialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="rounded-lg">
                    <HelpCircle className="w-4 h-4" />
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto rounded-2xl">
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-xl">
                      <span>🦭</span>
                      <span>Welcome to Manatee!</span>
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-5 text-sm">
                    <p className="text-muted-foreground">
                      Create beautiful BPMN diagrams with a simple, chill DSL. 
                      No account needed, works offline, share with a link! 
                    </p>
                    
                    <section>
                      <h3 className="font-semibold text-base mb-2 flex items-center gap-2">
                        <span>🌊</span> Basic Syntax
                      </h3>
                      <pre className="bg-muted/50 border rounded-xl p-4 overflow-x-auto text-xs">
{`// Define nodes: type:id "Label"
start:start "Begin Here"
task:process "Do Something"
end:end "All Done"

// Connect them: from -> to
start -> process -> end`}
                      </pre>
                    </section>

                    <section>
                      <h3 className="font-semibold text-base mb-2 flex items-center gap-2">
                        <span>🎨</span> Node Types
                      </h3>
                      <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full bg-green-500"></span>
                          <code>start</code> - Start event
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full bg-red-500 border-2"></span>
                          <code>end</code> - End event
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded bg-gray-400"></span>
                          <code>task</code> - Activity
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rotate-45 bg-amber-500"></span>
                          <code>gateway</code> - Decision
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded bg-blue-400"></span>
                          <code>sub</code> - Subprocess
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full border-2 border-orange-400"></span>
                          <code>event</code> - Intermediate
                        </div>
                      </div>
                    </section>

                    <section>
                      <h3 className="font-semibold text-base mb-2 flex items-center gap-2">
                        <span>💨</span> Decision Labels
                      </h3>
                      <pre className="bg-muted/50 border rounded-xl p-4 overflow-x-auto text-xs">
{`gateway:check "Is it good?"
check -> yesPath [label: "Yes"]
check -> noPath [label: "No"]`}
                      </pre>
                    </section>

                    <section>
                      <h3 className="font-semibold text-base mb-2 flex items-center gap-2">
                        <span>📦</span> Subprocesses
                      </h3>
                      <pre className="bg-muted/50 border rounded-xl p-4 overflow-x-auto text-xs">
{`sub:checkout "Checkout Flow" {
  start:begin "Start"
  task:pay "Pay"
  end:done "Done"
  
  begin -> pay -> done
}`}
                      </pre>
                      <p className="text-xs text-muted-foreground mt-2">
                        Click <strong>+</strong> for a preview, <strong>⤢</strong> to zoom in!
                      </p>
                    </section>

                    <section>
                      <h3 className="font-semibold text-base mb-2 flex items-center gap-2">
                        <span>🔗</span> Sharing
                      </h3>
                      <p className="text-muted-foreground">
                        Hit <strong>Share</strong> to copy a URL with your diagram embedded. 
                        Send it to anyone - they will see exactly what you see!
                      </p>
                    </section>

                    <div className="pt-2 border-t text-center text-muted-foreground text-xs">
                      Made with love by the sea • Manatee v1.0
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 flex overflow-hidden min-h-0">
        {/* Code editor */}
        {(viewMode === 'code' || viewMode === 'split') && (
          <div className={`${viewMode === 'split' ? 'w-1/2 border-r' : 'w-full'} flex flex-col min-h-0`}>
            <div className="p-2.5 border-b bg-muted/30 flex items-center gap-2 text-sm text-muted-foreground shrink-0">
              <Waves className="w-4 h-4 text-teal-500" />
              <span>DSL Code</span>
              <span className="ml-auto text-xs opacity-60">Type your flow~</span>
            </div>
            <Textarea
              value={dslText}
              onChange={(e) => setDslText(e.target.value)}
              className="flex-1 font-mono text-sm resize-none border-0 rounded-none focus-visible:ring-0 p-4 min-h-0 bg-muted/20"
              placeholder="// Start your diagram here...&#10;// start:begin &quot;Let&apos;s go!&quot;"
              spellCheck={false}
            />
          </div>
        )}

        {/* Diagram view */}
        {(viewMode === 'diagram' || viewMode === 'split') && (
          <div className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} flex flex-col min-h-0`}>
            <div className="p-2.5 border-b bg-muted/30 flex items-center gap-2 text-sm text-muted-foreground shrink-0">
              <Maximize2 className="w-4 h-4 text-teal-500" />
              <span>Diagram</span>
              {layoutFlow.nodes.length > 0 && (
                <span className="ml-auto text-xs">
                  {layoutFlow.nodes.length} nodes, {layoutFlow.edges.length} edges
                </span>
              )}
            </div>
            <div className="flex-1 relative min-h-0">
              <DiagramRenderer 
                flow={layoutFlow} 
              />
            </div>
          </div>
        )}
      </main>

      {/* Mobile bottom nav */}
      {isMobile && (
        <nav className="border-t bg-card p-2 flex justify-around shrink-0">
          <Button
            variant={viewMode === 'code' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('code')}
            className="rounded-xl"
          >
            <Waves className="w-5 h-5" />
          </Button>
          <Button
            variant={viewMode === 'diagram' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('diagram')}
            className="rounded-xl"
          >
            <Maximize2 className="w-5 h-5" />
          </Button>
        </nav>
      )}
    </div>
  );
}
