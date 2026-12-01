"use client";

import { motion } from "framer-motion";
import { Card, CardContent } from "@/components/ui/card";
import { FlaskConical, Loader2 } from "lucide-react";
import { fadeInVariants } from "@/lib/animations";

interface EmptyStateProps {
  loading?: boolean;
}

export function EmptyState({ loading = false }: EmptyStateProps) {
  return (
    <motion.div initial="hidden" animate="visible" variants={fadeInVariants}>
      <Card className="rounded-xl bg-white/10 border border-white/20 backdrop-blur-xl shadow-lg">
        <CardContent className="pt-12 pb-12">
          <div className="text-center text-white/70">
            {loading ? (
              <>
                <Loader2 className="h-12 w-12 mx-auto mb-4 text-white/50 animate-spin" />
                <p>Loading card roles for hypergeometric analysis…</p>
              </>
            ) : (
              <>
                <FlaskConical className="h-12 w-12 mx-auto mb-4 text-white/50" />
                <p className="text-white/80 font-medium mb-1">
                  Opening Hand & Hypergeometric Probability Lab
                </p>
                <p className="text-sm text-white/60 max-w-md mx-auto">
                  Select a deck to see going 1st / going 2nd consistency KPIs and
                  draw a tagged test hand. Not a duel simulator.
                </p>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
