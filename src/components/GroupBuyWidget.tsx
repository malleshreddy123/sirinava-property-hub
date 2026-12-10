import React, { useState } from 'react';
import { PropertyRecord } from '../types/property';
import { trackVisitorInquiryConversion } from '../services/visitorTracking';
import { Users, ShieldCheck, Award, ChevronDown, ChevronUp, AlertTriangle, PhoneCall, CheckCircle2, ArrowRight, Gift, HelpCircle, Handshake } from 'lucide-react';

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
      content: `Homz N Space forms a group of interested property seekers to all the Top Developers across all the projects on a monthly basis to get you the absolute BEST discounted price for the property. It's like choosing the "Unit of your choice" & also getting a "Whole-Sale" price for it.`
    },
    {
      icon: Gift,
      title: "What's in it for me?",
      content: `With the power of GROUP BUY nobody in the market can offer you a "Whole-Sale" price. It's something you can't even get by booking directly or through any other routes. You would get the "BEST POSSIBLE DISCOUNTED PRICE" for the unit of your choice from the current available inventory of the developer. We don't charge you any Brokerage or fees for this facility. It's a 100% Free of Charge Service.`
    },
    {
      icon: Handshake,
      title: 'What\'s in it for Homz N Space?',
      content: `Homz N Space acts as a property seeker's consolidator & signs a contract with property developers to facilitate the "GROUP BUY" option with an annual commitment & minimal fees from the developer.`
    },
    {
      icon: ArrowRight,
      title: 'How do I join Group Buy?',
      content: `Fill in the Reserve My Seat form or call our team at 9590 144 144. This service is 100% Free of Charge. We will then guide you through the rest of the process.`
    }
  ];

  return (
    <div className="bg-[#18110e] text-[#fbf8f5] rounded-2xl p-6 sm:p-8 shadow-2xl border border-[#78350f] my-6 overflow-hidden relative">
      {/* Background ambient glow */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-amber-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-96 h-96 bg-orange-700/10 rounded-full blur-3xl pointer-events-none" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 relative z-10">
        {/* Left Column: Explanation & Accordions */}
        <div className="lg:col-span-7 space-y-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-semibold mb-3 tracking-wide uppercase border border-amber-500/30">
              <Users className="w-3.5 h-3.5" /> Exclusive Group Buying Power
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-3">
              Wholesale Pricing for <span className="text-amber-400">{property.title || 'this project'}</span>
            </h2>
            <p className="text-amber-100/80 text-sm sm:text-base leading-relaxed">
              Homz N Space forms a group of interested property seekers to all the top developers, across all projects, every month, to get you the best discounted price for the unit of your choice.
            </p>
          </div>

          {/* 3 Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="bg-[#231712] border border-amber-900/50 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-amber-600/20 text-amber-400 flex items-center justify-center font-bold text-sm mb-3 border border-amber-500/30">
                1
              </div>
              <div>
                <h3 className="text-xs font-bold text-amber-200 mb-1">Reserve your seat</h3>
                <p className="text-[11px] text-amber-100/70">Use the form or call 9590 144 144.</p>
              </div>
            </div>

            <div className="bg-[#231712] border border-amber-900/50 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-amber-600/20 text-amber-400 flex items-center justify-center font-bold text-sm mb-3 border border-amber-500/30">
                2
              </div>
              <div>
                <h3 className="text-xs font-bold text-amber-200 mb-1">We bring the group</h3>
                <p className="text-[11px] text-amber-100/70">Every month, for the top developers.</p>
              </div>
            </div>

            <div className="bg-[#231712] border border-amber-900/50 rounded-xl p-4 flex flex-col justify-between">
              <div className="w-8 h-8 rounded-lg bg-amber-600/20 text-amber-400 flex items-center justify-center font-bold text-sm mb-3 border border-amber-500/30">
                3
              </div>
              <div>
                <h3 className="text-xs font-bold text-amber-200 mb-1">Wholesale price</h3>
                <p className="text-[11px] text-amber-100/70">For your unit choice, zero brokerage.</p>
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
                  className="bg-[#231712] border border-amber-900/60 rounded-xl overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    onClick={() => toggleAccordion(index)}
                    className="w-full flex items-center justify-between p-4 text-left font-medium text-amber-100 hover:bg-amber-950/40 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/30">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-xs sm:text-sm font-semibold tracking-wide">{item.title}</span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-amber-400/70 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-1 text-xs sm:text-sm text-amber-100/80 leading-relaxed border-t border-amber-900/40">
                      {item.content}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Lead Form & Trust Badges */}
        <div className="lg:col-span-5 bg-[#241914] border border-amber-800/60 rounded-2xl p-6 flex flex-col justify-between shadow-xl relative">
          <div>
            {/* Trust Badges */}
            <div className="space-y-2 pb-4 border-b border-amber-900/60 mb-5">
              <div className="flex items-center gap-2.5 text-xs text-amber-200 font-medium">
                <Users className="w-4 h-4 text-amber-400 shrink-0" />
                <span>1000+ happy customers</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-amber-200 font-medium">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Verified developers</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-amber-200 font-medium">
                <Award className="w-4 h-4 text-amber-400 shrink-0" />
                <span>100% free, no brokerage</span>
              </div>
            </div>

            <div className="mb-5">
              <h3 className="text-xl sm:text-2xl font-bold text-white mb-2 tracking-tight">
                Save up to <span className="text-amber-400">{maxSavings}</span> with Group Buy
              </h3>
              <p className="text-xs text-amber-100/70 leading-relaxed">
                Buyers have saved up to {maxSavings} through Group Buy. Share your details and our expert calls you with the group price for this project. 100% free, no brokerage.
              </p>
            </div>

            {submitted ? (
              <div className="bg-emerald-950/60 border border-emerald-600/50 rounded-xl p-5 text-center space-y-3 my-4">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                <h4 className="text-sm font-bold text-white">Seat Reserved Successfully!</h4>
                <p className="text-xs text-emerald-200/90">
                  Our group pricing expert will call you shortly with wholesale pricing details for {property.title}.
                </p>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="text-xs text-amber-300 underline font-medium hover:text-amber-200 pt-1"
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
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-amber-300 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-10 px-3.5 bg-[#18110e] border border-amber-900/80 rounded-xl text-xs text-white placeholder-amber-100/30 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-amber-300 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-10 px-3.5 bg-[#18110e] border border-amber-900/80 rounded-xl text-xs text-white placeholder-amber-100/30 focus:outline-none focus:border-amber-500 font-mono-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-bold text-amber-300 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Please enter your email"
                    className="w-full h-10 px-3.5 bg-[#18110e] border border-amber-900/80 rounded-xl text-xs text-white placeholder-amber-100/30 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    className="w-full h-11 bg-gradient-to-r from-amber-600 to-orange-700 hover:from-amber-500 hover:to-orange-600 text-white font-semibold text-xs rounded-xl shadow-lg shadow-amber-900/30 transition-all flex items-center justify-center gap-2"
                  >
                    Get My Group Buy Price
                  </button>

                  <a
                    href="tel:9590144144"
                    className="w-full h-10 bg-[#18110e] border border-amber-800/80 hover:bg-amber-950/50 text-amber-200 font-medium text-xs rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    <PhoneCall className="w-3.5 h-3.5 text-amber-400" /> Talk to an Expert (9590 144 144)
                  </a>
                </div>
              </form>
            )}
          </div>

          {/* Warning Note */}
          <div className="mt-5 p-3.5 bg-[#18110e] border border-amber-900/80 rounded-xl flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-[11px] text-amber-100/80 leading-relaxed">
              <span className="font-bold text-amber-300">Reach us first:</span> We can only help if you contact us before booking, by the enquiry form or by phone. It is difficult to include you after booking, or if your enquiry is posted on many websites, as the developer's group scheme follows a set process.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
