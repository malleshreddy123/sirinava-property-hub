import React, { useState } from 'react';
import { PropertyRecord } from '../types/property';
import { trackVisitorInquiryConversion } from '../services/visitorTracking';
import {
  Users,
  ShieldCheck,
  Award,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  PhoneCall,
  CheckCircle2,
  ArrowRight,
  Gift,
  HelpCircle,
  Handshake,
} from 'lucide-react';

interface GroupBuyWidgetProps {
  property: PropertyRecord;
  onInquirySubmitted?: (data: { name: string; phone: string; email: string; plan: string }) => void;
}

export const GroupBuyWidget: React.FC<GroupBuyWidgetProps> = ({ property, onInquirySubmitted }) => {
  const [openAccordion, setOpenAccordion] = useState<number | null>(0);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxSavings = property.groupBuyMaxSavings || '₹9.8 Lakhs';

  const toggleAccordion = (index: number) => {
    setOpenAccordion(openAccordion === index ? null : index);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!phone.trim() || phone.replace(/\D/g, '').length < 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    setErrorMsg(null);
    setSubmitted(true);
    trackVisitorInquiryConversion();
    if (onInquirySubmitted) {
      onInquirySubmitted({
        name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        plan: 'Group Buy',
      });
    }
  };

  const accordions = [
    {
      icon: HelpCircle,
      title: 'What is Group Buy?',
      content: `Sirinava Estates forms a group of interested property seekers to all the top developers across all verified projects on a monthly basis to get you the absolute best discounted price for the property. It's like choosing the unit of your choice and also getting wholesale pricing for it.`,
    },
    {
      icon: Gift,
      title: "What's in it for me?",
      content: `With the power of Group Buy, we negotiate institutional volume discounts. You receive the best possible discounted price for the unit of your choice from developer inventory, with zero brokerage and zero consultant fees.`,
    },
    {
      icon: Handshake,
      title: 'What is in it for Sirinava Estates?',
      content: `Sirinava Estates acts as a buyer consolidator with direct developer agreements to facilitate bulk group booking allocations with institutional efficiency.`,
    },
    {
      icon: ArrowRight,
      title: 'How do I join Group Buy?',
      content: `Fill in the Reserve My Seat form or call our team at 9590 144 144. This service is 100% free of charge. We will then guide you through the developer allocation process.`,
    },
  ];

  return (
    <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 text-slate-100 rounded-2xl p-6 sm:p-8 shadow-xl border border-teal-900/50 my-6 overflow-hidden relative">
      {/* Background ambient glow */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 relative z-10">
        {/* Left Column: Explanation & Accordions */}
        <div className="lg:col-span-7 space-y-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-xs font-semibold mb-3 tracking-wide uppercase border border-teal-500/30">
              <Users className="w-3.5 h-3.5" /> Exclusive Group Buying Power
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-3">
              Wholesale Pricing for <span className="text-teal-300">{property.title || 'this project'}</span>
            </h2>
            <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
              Sirinava Estates pools interested property buyers together to negotiate direct wholesale discounts with verified developers, saving you lakhs on your chosen unit with zero brokerage.
            </p>
          </div>

          {/* 3 Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-teal-600/30 text-teal-300 flex items-center justify-center font-bold text-sm mb-3 border border-teal-500/30">
                1
              </div>
              <div>
                <h3 className="text-xs font-bold text-white mb-1">Reserve your seat</h3>
                <p className="text-[11px] text-slate-300">Use the form or call 9590 144 144.</p>
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-teal-600/30 text-teal-300 flex items-center justify-center font-bold text-sm mb-3 border border-teal-500/30">
                2
              </div>
              <div>
                <h3 className="text-xs font-bold text-white mb-1">We bring the group</h3>
                <p className="text-[11px] text-slate-300">Aggregated monthly for top developers.</p>
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-teal-600/30 text-teal-300 flex items-center justify-center font-bold text-sm mb-3 border border-teal-500/30">
                3
              </div>
              <div>
                <h3 className="text-xs font-bold text-white mb-1">Wholesale price</h3>
                <p className="text-[11px] text-slate-300">For your unit choice, zero brokerage.</p>
              </div>
            </div>
          </div>

          {/* Accordions */}
          <div className="space-y-3 pt-2">
            {accordions.map((item, index) => {
              const Icon = item.icon;
              const isOpen = openAccordion === index;
              return (
                <div
                  key={index}
                  className="bg-white/5 border border-white/10 rounded-xl overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    onClick={() => toggleAccordion(index)}
                    className="w-full flex items-center justify-between p-4 text-left font-medium text-slate-100 hover:bg-white/5 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-lg bg-teal-500/20 text-teal-300 flex items-center justify-center shrink-0 border border-teal-500/30">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-xs sm:text-sm font-semibold tracking-wide">{item.title}</span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-teal-300 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-1 text-xs sm:text-sm text-slate-300 leading-relaxed border-t border-white/10">
                      {item.content}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Lead Form & Trust Badges */}
        <div className="lg:col-span-5 bg-white/5 border border-white/15 rounded-2xl p-6 flex flex-col justify-between shadow-xl relative backdrop-blur-xs">
          <div>
            {/* Trust Badges */}
            <div className="space-y-2 pb-4 border-b border-white/10 mb-5">
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <Users className="w-4 h-4 text-teal-400 shrink-0" />
                <span>1000+ happy property buyers</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
                <span>RERA verified developers</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <Award className="w-4 h-4 text-teal-400 shrink-0" />
                <span>100% free service · Zero brokerage</span>
              </div>
            </div>

            <div className="mb-5">
              <h3 className="text-xl sm:text-2xl font-bold text-white mb-2 tracking-tight">
                Save up to <span className="text-teal-300">{maxSavings}</span> with Group Buy
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Buyers have unlocked wholesale savings through Group Buy. Share your details and our senior pricing strategist will call you with the discounted group pricing for this project.
              </p>
            </div>

            {submitted ? (
              <div className="bg-teal-950/80 border border-teal-500/50 rounded-xl p-5 text-center space-y-3 my-4">
                <CheckCircle2 className="w-10 h-10 text-teal-300 mx-auto" />
                <h4 className="text-sm font-bold text-white">Seat Reserved Successfully!</h4>
                <p className="text-xs text-teal-200/90">
                  Our group pricing expert will call you shortly with wholesale pricing details for {property.title}.
                </p>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="text-xs text-teal-300 underline font-medium hover:text-teal-200 pt-1"
                >
                  Submit another request
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {errorMsg && (
                  <div className="p-2.5 bg-red-950/60 border border-red-700/50 text-red-200 text-xs rounded-lg">
                    {errorMsg}
                  </div>
                )}
                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-teal-200 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-10 px-3.5 bg-slate-950/60 border border-white/20 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-teal-200 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-10 px-3.5 bg-slate-950/60 border border-white/20 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400 font-mono-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-teal-200 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Please enter your email"
                    className="w-full h-10 px-3.5 bg-slate-950/60 border border-white/20 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400"
                  />
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    className="w-full h-11 bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-teal-950/50 transition-all flex items-center justify-center gap-2"
                  >
                    Get My Group Buy Price
                  </button>

                  <a
                    href="tel:9590144144"
                    className="w-full h-10 bg-white/5 border border-white/15 hover:bg-white/10 text-slate-200 font-medium text-xs rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    <PhoneCall className="w-3.5 h-3.5 text-teal-300" /> Talk to an Expert (9590 144 144)
                  </a>
                </div>
              </form>
            )}
          </div>

          {/* Warning Note */}
          <div className="mt-5 p-3.5 bg-white/5 border border-white/10 rounded-xl flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
            <div className="text-[11px] text-slate-300 leading-relaxed">
              <span className="font-bold text-white">Reach us first:</span> We can only assist if you connect before booking through the inquiry form or by phone. Once registered directly with the builder, group buy allocations cannot be retroactively applied.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
