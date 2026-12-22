"use client"

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Sparkles, Zap } from "lucide-react"

interface AutoEnhanceModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onEnhance: (prompt: string) => void
}

export function AutoEnhanceModal({ open, onOpenChange, onEnhance }: AutoEnhanceModalProps) {
  const [prompt, setPrompt] = useState("")
  const { t } = useTranslation("deliveryCenter")
  const tt = (key: string, defaultValue: string) => t(`cutosEditor.autoEnhance.${key}`, { defaultValue })

  const handleEnhance = () => {
    if (!prompt.trim()) {
      onEnhance(tt("defaultPrompt", "分析我的视频时间线并自动应用智能优化。请检查所有片段，自动完成开头与结尾空白裁剪、应用更合适的电影感效果、在需要时移除绿幕、通过合理切分优化节奏，并执行其他有帮助的优化。请直接自动应用建议的修改。"))
    } else {
      onEnhance(`${prompt}\n\n${tt("promptSuffix", "请根据我的需求，自动对时间线应用合适的剪辑和增强。")}`)
    }
    setPrompt("")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-[var(--accent)]" />
            {tt("title", "智能增强视频")}
          </DialogTitle>
          <DialogDescription>
            {tt("description", "描述你的目标，或留空让系统自动做通用优化（裁剪空白、应用效果、优化节奏等）")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="enhance-prompt">{tt("label", "想重点增强什么？（可选）")}</Label>
            <Input
              id="enhance-prompt"
              placeholder={tt("placeholder", "例如：更电影感、突出动作场面、去除绿幕...")}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="h-10"
            />
          </div>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
            {tt("cancel", "取消")}
          </Button>
          <Button onClick={handleEnhance} className="flex-1 bg-[var(--accent)] text-[var(--accent-on)] hover:bg-[var(--accent-hover)]">
            <Sparkles className="h-4 w-4 mr-2" />
            {tt("confirm", "立即增强")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
