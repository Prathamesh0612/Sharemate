import React from 'react';
import { motion } from 'framer-motion';
import { Linkedin, Github, Instagram, Dribbble } from 'lucide-react';


const Team = () => {
    const fadeInUp = {
        initial: { opacity: 0, y: 40 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true },
        transition: { duration: 0.7, ease: 'easeOut' }
    };

    React.useEffect(() => {
        document.title = "The Team | ShareMate";
    }, []);

    const teamMembers = [
        {
            name: 'Prathamesh Agrawal',
            role: 'Lead Developer & Architect',
            bio: 'The visionary behind Sharemate\'s core technology, focusing on robust backend architecture and data security.',
            image: '/images/team/prathamesh.jpg',
            links: [
                { icon: <Linkedin size={18} />, url: 'https://linkedin.com/in/prathamesha612' },
                { icon: <Github size={18} />, url: 'https://github.com/Prathamesh0612' },
                { icon: <Instagram size={18} />, url: 'https://www.instagram.com/prathamesh._.6?igsh=em1iNzdwZ2VnN3Fq' }
            ],
            color: 'from-[#009FFD] to-[#2A2A72]'
        },
        {
            name: 'Anuj Shriyal',
            role: 'UI/UX Designer & Frontend Lead',
            bio: 'The creative force crafting Sharemate\'s intuitive user experience and elegant, responsive interface design.',
            image: '/images/team/anuj.png',
            links: [
                { icon: <Linkedin size={18} />, url: 'https://linkedin.com/in/anuj-shriyal-5155a8314' },
                { icon: <Instagram size={18} />, url: 'https://www.instagram.com/anuj_98_s?igsh=djh4bG92azY3Yzk0' },
                { icon: <Dribbble size={18} />, url: 'https://lordxdesign.netlify.app' }
            ],
            color: 'from-[#b000e8] to-[#FF007F]'
        }
    ];

    return (
        <div className="min-h-screen pt-24 pb-20 px-4 sm:px-6 max-w-6xl mx-auto text-white">

            <motion.section className="text-center py-14 sm:py-20" {...fadeInUp}>
                <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-5" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    The Minds Behind <span className="gradient-text">the Magic.</span>
                </h1>
                
                <p className="text-base sm:text-lg max-w-2xl mx-auto text-gray-400 leading-relaxed">
                    We are a passionate team dedicated to making digital sharing simpler, faster, and
                    more secure for everyone.
                </p>
            </motion.section>

            <motion.section className="py-12" {...fadeInUp}>
                <div className="flex flex-wrap justify-center gap-10 sm:gap-16 text-center mt-10">
                    {teamMembers.map((member, i) => (
                        <motion.div
                            key={member.name}
                            initial={{ opacity: 0, scale: 0.9 }}
                            whileInView={{ opacity: 1, scale: 1 }}
                            whileHover={{ y: -10, transition: { duration: 0.3 } }}
                            viewport={{ once: true }}
                            transition={{ delay: i * 0.2, type: 'spring', stiffness: 100 }}
                            className="glass-glow p-8 rounded-[2.5rem] border border-white/10 w-80 group relative"
                        >
                            <div className="shimmer absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <div className={`absolute -top-10 -right-10 w-40 h-40 bg-gradient-to-br ${member.color} opacity-20 rounded-full blur-3xl group-hover:opacity-40 transition-all duration-500`}></div>
                            
                            <motion.img 
                                whileHover={{ scale: 1.1, rotate: 5 }}
                                src={member.image} 
                                alt={member.name} 
                                className="w-32 h-32 rounded-full mx-auto mb-6 border-4 border-[#3b5af2]/40 object-cover shadow-2xl relative z-10"
                                onError={(e) => { e.target.src = 'https://ui-avatars.com/api/?name=' + member.name + '&background=random' }}
                            />
                            
                            <h3 className="text-2xl font-bold text-white mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>{member.name}</h3>
                            <p className="text-[#60a5fa] text-sm font-semibold mb-6 uppercase tracking-wider">{member.role}</p>
                            <p className="text-gray-400 text-sm leading-relaxed mb-8 h-20 px-2">
                                {member.bio}
                            </p>
                            
                            <div className="flex items-center justify-center gap-4 relative z-10">
                                {member.links.map((link, j) => (
                                    <motion.a
                                        key={j}
                                        whileHover={{ scale: 1.2, y: -2 }}
                                        whileTap={{ scale: 0.9 }}
                                        href={link.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center text-gray-400 hover:text-white hover:bg-[#3b5af2]/30 border border-white/5 hover:border-[#3b5af2]/50 transition-all shadow-lg"
                                    >
                                        {link.icon}
                                    </motion.a>
                                ))}
                            </div>
                        </motion.div>
                    ))}
                </div>
            </motion.section>
        </div>
    );
};

export default Team;
